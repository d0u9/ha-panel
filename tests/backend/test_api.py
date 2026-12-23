"""Drive the panel API with a real store and no Home Assistant."""

import json
from pathlib import Path
import sys
import tempfile
from types import ModuleType
import unittest
from unittest.mock import AsyncMock, Mock

ROOT = Path(__file__).resolve().parents[2] / "integration/ha_panel"
package = ModuleType("ha_panel_api_test")
package.__path__ = [str(ROOT)]
sys.modules[package.__name__] = package

from ha_panel_api_test import accounts, api, devices, entity_policy, environment, http_policy, registry_policy  # noqa: E402
from ha_panel_api_test.serving import Caller, Request, Route  # noqa: E402
from ha_panel_api_test.store import InvalidData, PanelStore, Section  # noqa: E402

ALICE, BOB = Caller("alice", True), Caller("bob", False)
RULES = json.dumps([{"ref": {"entityId": "sensor.example_temperature"}, "hidden": True}]).encode()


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
        self.api = api.PanelApi(self.home, self.store, {"entity-manager": self.reconciler}, AsyncMock(return_value={}))
        self.offers = self.api.offers(None)

    async def call(self, method, path, caller=ALICE, params=None, **request):
        route, = [offer for offer in self.offers if isinstance(offer, Route) and (offer.method, offer.path) == (method, api.BASE + path)]
        fields = {"query": {}, "headers": {}} | request
        return await route.handle(Request(caller, params or {}, **fields))

    def document(self):
        return {"section": "entity-manager", "filename": "entity-policy.json"}

    async def test_a_repeated_save_gives_the_same_answer(self):
        read = await self.call("get", "/{section}/{filename}", BOB, self.document())
        changes = []
        cancel = self.api.listen(changes.append)
        save = {"params": self.document(), "headers": {"If-Match": read.headers["ETag"]}}
        first = await self.call("put", "/{section}/{filename}", content=RULES, **save)
        self.assertEqual(first.status, 204)
        self.assertEqual(await self.call("put", "/{section}/{filename}", content=RULES, **save), first)
        self.assertEqual(changes, [{"section": "entity-manager"}] * 2)
        self.assertEqual((await self.call("put", "/{section}/{filename}", content=b"[]", **save)).status, 412)
        cancel()
        cancel()
        self.reconciler.reconcile.assert_awaited()

    async def test_a_document_is_read_as_the_home_has_it_with_the_stored_revision(self):
        stored = await self.call("get", "/{section}/{filename}", BOB, self.document())
        self.api.actual = AsyncMock(return_value={"entity-manager": RULES})
        read = await self.call("get", "/{section}/{filename}", BOB, self.document())
        self.assertEqual((read.content, read.headers["ETag"]), (RULES, stored.headers["ETag"]))
        self.api.actual.assert_awaited_once_with("entity-manager")
        # What the home cannot tell completely is shown as stored.
        self.api.actual = AsyncMock(return_value={"entity-manager": InvalidData("unreadable")})
        self.assertEqual(await self.call("get", "/{section}/{filename}", BOB, self.document()), stored)

    async def test_refusals_have_their_own_status(self):
        put = ("put", "/{section}/{filename}")
        self.assertEqual((await self.call(*put, params=self.document(), content=RULES)).status, 428)
        version = {"If-Match": (await self.call("get", "/{section}/{filename}", params=self.document())).headers["ETag"]}
        self.assertEqual((await self.call(*put, params=self.document(), headers=version, content=b"{}")).status, 400)
        self.assertEqual((await self.call("get", "/{section}/{filename}", params={"section": "none", "filename": "a.json"})).status, 404)
        native = {"section": "example", "filename": "example.yaml"}
        self.assertEqual((await self.call("get", "/{section}/{filename}", BOB, native)).status, 403)

    def test_only_what_every_page_shows_is_public(self):
        definitions = {module.SECTION: module.DEFINITION for module in (accounts, entity_policy, environment, http_policy, registry_policy)}
        definitions[devices.SECTION] = devices.DEFINITION
        self.assertEqual({name for name, section in definitions.items() if section.public}, {"entity-manager", "environment"})

    async def test_a_section_save_needs_distinct_named_files(self):
        for parts in ((), ((None, b""),), (("a.svg", b"1"), ("a.svg", b"2"))):
            with self.subTest(parts=parts):
                reply = await self.call("put", "/{section}", params={"section": "environment"}, headers={"If-None-Match": "*"}, parts=parts)
                self.assertEqual(reply.status, 400)

    async def test_resolving_a_conflict_twice_succeeds(self):
        self.store.preserve_conflict("entity-manager", {"entity-policy.json": RULES})
        version, = self.store.conflict_versions("entity-manager")
        params = {"section": "entity-manager", "version": version}
        self.assertEqual((await self.call("get", "/conflicts/{section}/{version}", params=params)).mime, "application/zip")
        for _ in range(2):
            self.assertEqual((await self.call("delete", "/conflicts/{section}/{version}", params=params)).status, 204)
        self.assertEqual((await self.call("get", "/conflicts/{section}/{version}", params=params)).status, 404)

    def test_only_reading_is_open_to_everyone(self):
        self.assertEqual([offer.path for offer in self.offers if isinstance(offer, Route) and not offer.admin],
                         [api.BASE + "/{section}/{filename}"])


if __name__ == "__main__":
    unittest.main()
