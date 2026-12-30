"""Drive the panel API with a real store and no Home Assistant."""

from datetime import datetime, timedelta
import io
import json
from pathlib import Path
import sys
import tempfile
from types import ModuleType
import unittest
from unittest.mock import AsyncMock, Mock
import zipfile

ROOT = Path(__file__).resolve().parents[2] / "integration/ha_panel"
package = ModuleType("ha_panel_api_test")
package.__path__ = [str(ROOT)]
sys.modules[package.__name__] = package

from ha_panel_api_test import accounts, api, conflicts, devices, entity_policy, environment, http_policy, registry_policy  # noqa: E402
from ha_panel_api_test.serving import Caller, Request, Route  # noqa: E402
from ha_panel_api_test.store import EDITED, OLD_FORMAT, InvalidData, PanelStore, Section  # noqa: E402

ALICE, BOB = Caller("alice", True), Caller("bob", False)
RULES = json.dumps({"sensor.example_temperature": {"hidden": True}}).encode()


class ExpectedRevisionTest(unittest.TestCase):
    def test_a_proxy_rewritten_etag_names_the_same_revision(self):
        for sent in ('"abc"', 'W/"abc"', '"abc-zstd"'):
            with self.subTest(sent=sent):
                self.assertEqual(api.expected_revision({"If-Match": sent}), '"abc"')


class PanelApiTest(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        native = Section("example.yaml", lambda _: None, external_path=Path(folder.name).resolve() / "example.yaml")
        self.store = PanelStore(Path(folder.name).resolve() / "data", {"example": native, entity_policy.SECTION: entity_policy.DEFINITION})
        self.reconciler, self.home = Mock(reconcile=AsyncMock()), Mock()
        self.api = api.PanelApi(self.home, self.store, {"entities": self.reconciler}, AsyncMock(return_value={}), AsyncMock(return_value={}))
        self.offers = self.api.offers(None)

    async def call(self, method, path, caller=ALICE, params=None, **request):
        route, = [offer for offer in self.offers if isinstance(offer, Route) and (offer.method, offer.path) == (method, api.BASE + path)]
        fields = {"query": {}, "headers": {}} | request
        return await route.handle(Request(caller, params or {}, **fields))

    def document(self):
        return {"section": "entities", "filename": "entities.json"}

    async def test_a_repeated_save_gives_the_same_answer(self):
        read = await self.call("get", "/{section}/{filename}", BOB, self.document())
        changes = []
        cancel = self.api.listen(changes.append)
        save = {"params": self.document(), "headers": {"If-Match": read.headers["ETag"]}}
        first = await self.call("put", "/{section}/{filename}", content=RULES, **save)
        self.assertEqual(first.status, 204)
        self.assertEqual(await self.call("put", "/{section}/{filename}", content=RULES, **save), first)
        self.assertEqual(changes, [{"section": "entities"}] * 2)
        self.assertEqual((await self.call("put", "/{section}/{filename}", content=b"[]", **save)).status, 412)
        cancel()
        cancel()
        self.reconciler.reconcile.assert_awaited()

    async def test_a_document_is_read_as_the_home_has_it_with_the_stored_revision(self):
        stored = await self.call("get", "/{section}/{filename}", BOB, self.document())
        self.api.actual = AsyncMock(return_value={"entities": RULES})
        read = await self.call("get", "/{section}/{filename}", BOB, self.document())
        self.assertEqual((read.content, read.headers["ETag"]), (RULES, stored.headers["ETag"]))
        self.api.actual.assert_awaited_once_with("entities")
        # What the home cannot tell completely is shown as stored.
        self.api.actual = AsyncMock(return_value={"entities": InvalidData("unreadable")})
        self.assertEqual(await self.call("get", "/{section}/{filename}", BOB, self.document()), stored)

    async def test_refusals_have_their_own_status(self):
        put = ("put", "/{section}/{filename}")
        self.assertEqual((await self.call(*put, params=self.document(), content=RULES)).status, 428)
        version = {"If-Match": (await self.call("get", "/{section}/{filename}", params=self.document())).headers["ETag"]}
        self.assertEqual((await self.call(*put, params=self.document(), headers=version, content=b"[]")).status, 400)
        self.assertEqual((await self.call("get", "/{section}/{filename}", params={"section": "none", "filename": "a.json"})).status, 404)
        native = {"section": "example", "filename": "example.yaml"}
        self.assertEqual((await self.call("get", "/{section}/{filename}", BOB, native)).status, 403)

    def test_only_what_every_page_shows_is_public(self):
        definitions = {module.SECTION: module.DEFINITION for module in (accounts, entity_policy, environment, http_policy)} | registry_policy.DEFINITIONS
        definitions[devices.SECTION] = devices.DEFINITION
        self.assertEqual({name for name, section in definitions.items() if section.public}, {"entities", "environment"})

    async def test_a_section_save_needs_distinct_named_files(self):
        for parts in ((), ((None, b""),), (("a.svg", b"1"), ("a.svg", b"2"))):
            with self.subTest(parts=parts):
                reply = await self.call("put", "/{section}", params={"section": "environment"}, headers={"If-None-Match": "*"}, parts=parts)
                self.assertEqual(reply.status, 400)

    async def test_resolving_a_conflict_twice_succeeds(self):
        self.store.preserve_conflict("entities", {"entities.json": RULES}, EDITED)
        version, = self.store.conflict_versions("entities")
        params = {"section": "entities", "version": version}
        self.assertEqual((await self.call("get", "/conflicts/{section}/{version}", params=params)).mime, "application/zip")
        for _ in range(2):
            self.assertEqual((await self.call("delete", "/conflicts/{section}/{version}", params=params)).status, 204)
        self.assertEqual((await self.call("get", "/conflicts/{section}/{version}", params=params)).status, 404)

    async def test_the_status_says_when_why_and_what_was_replaced_and_what_no_export_has(self):
        self.store.preserve_conflict("entities", {"entities.json": RULES}, EDITED)
        self.api.left_out = AsyncMock(return_value={"entities": [{"item": "Example", "options": ["one", "two"]}]})
        state = json.loads((await self.call("get", "/configuration-status")).content)["entities"]
        copy, = state["conflicts"]
        self.assertGreater(copy["keptAt"], 1_700_000_000_000)
        self.assertEqual((copy["reason"], copy["differences"]), (EDITED, [{"what": "sensor.example_temperature, hidden", "kept": "true", "now": "–"}]))
        self.assertEqual(state["notExported"], ["Example: one, two"])

    async def test_only_a_full_export_can_be_imported(self):
        for query, expected in (({}, True), ({"section": "entities"}, False)):
            reply = await self.call("get", "/export", query=query)
            with self.subTest(query=query), zipfile.ZipFile(io.BytesIO(reply.content)) as archive:
                self.assertEqual("export.json" in archive.namelist(), expected)
                if expected:
                    info = json.loads(archive.read("export.json"))
                    self.assertEqual((info["base"], datetime.fromisoformat(info["exportedAt"]).utcoffset()), ({}, timedelta(0)))

    async def test_an_issue_holds_no_value_of_a_kept_copy(self):
        # Every signed-in user can read issues; the section may be for administrators only.
        self.store.preserve_conflict("entities", {"entities.json": RULES}, EDITED)
        self.home.local_time.return_value = "2026-01-02 03:04"
        conflicts.report_conflicts(self.home, conflicts.described(self.store))
        self.assertNotIn("sensor.example_temperature", str(self.home.report.call_args_list))
        versions, shown = await conflicts.KeptCopies(self.home, self.store, self.api.actual).read("entities")
        self.assertEqual(versions, self.store.conflict_versions("entities"))
        self.assertIn("sensor.example_temperature", str(shown))

    def test_a_damaged_copy_does_not_keep_the_panel_from_starting(self):
        folder = self.store.root / ".conflicts" / "entities"
        folder.mkdir(parents=True)
        good = self.store.package({"entities": ({"entities.json": RULES}, ())})
        # One bit says that the file is encrypted; another method of compression is not supported.
        for damaged in (b"damaged", good.replace(b"PK\x01\x02\x14\x03\x14\x00\x00", b"PK\x01\x02\x14\x03\x14\x00\x01"), good.replace(b"\x08\x00", b"\x07\x00")):
            with self.subTest(damaged=damaged):
                (folder / f"{'a' * 64}.zip").write_bytes(damaged)
                copy, = conflicts.described(self.store)["entities"]["conflicts"]
                self.assertEqual((copy["reason"], copy["differences"]), ("The copy cannot be read.", None))

    def test_an_accounts_copy_in_an_older_format_is_still_compared(self):
        definition = accounts.DEFINITION
        old = {"accounts.json": json.dumps({"alice": {"name": "Alice", "group": "admin"}}).encode()}
        new = {"accounts.json": json.dumps({"alice": {"name": "Alice", "group": "owner"}}).encode()}
        self.assertEqual(conflicts.differences(definition, old, new), [{"what": "alice, group", "kept": "admin", "now": "owner"}])
        self.assertIsNone(conflicts.differences(definition, {"accounts.json": b"["}, new))
        # One that names none of the present items may mean something else by its names.
        unrelated = {"accounts.json": json.dumps({"people": {"name": "Alice", "group": "admin"}}).encode()}
        self.assertIsNone(conflicts.differences(definition, unrelated, new))
        self.assertIsNone(conflicts.differences(environment.DEFINITION, {}, {}))
        self.assertIn("older format", OLD_FORMAT)

    def test_only_reading_is_open_to_everyone(self):
        self.assertEqual([offer.path for offer in self.offers if isinstance(offer, Route) and not offer.admin],
                         [api.BASE + "/{section}/{filename}"])


if __name__ == "__main__":
    unittest.main()
