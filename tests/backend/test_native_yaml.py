"""Exercise automations, scripts and scenes, from the contract to an invented home's own YAML files."""

import io
import json
from pathlib import Path
from types import SimpleNamespace
import unittest
from unittest.mock import AsyncMock, Mock, patch
import zipfile

from support import ContractCase, load_panel, module

ROOT = Path(__file__).resolve().parents[2] / "integration/ha_panel"
UNUSED = ("onboarding", "entities", "accounts", "connections", "proxy", "registries", "release", "matter", "mqtt", "serve")


def load(issues):
    return load_panel("native_yaml", {f"test_ha_panel.ha.{name}": Mock(KINDS={}) for name in UNUSED} | {
        "test_ha_panel": module("test_ha_panel", __path__=[str(ROOT)]),
        "homeassistant": module("homeassistant"),
        "homeassistant.const": module("c", EVENT_HOMEASSISTANT_STARTED="started", EVENT_SERVICE_REGISTERED="service_registered"),
        "homeassistant.exceptions": module("e", HomeAssistantError=RuntimeError),
        "homeassistant.helpers": module("homeassistant.helpers", issue_registry=issues),
    })


def entry(key, alias="Example"):
    return {"id": key, "alias": alias}


def declared(entries):
    """The contract's document of these entries, as the home's file has them: a list with an id each, or by name."""
    pairs = entries.items() if isinstance(entries, dict) else [(one["id"], {name: value for name, value in one.items() if name != "id"}) for one in entries]
    return {key: {"entry": json.dumps(one)} for key, one in pairs}


def in_file(document, shape):
    """The same the other way."""
    entries = {key: json.loads(item["entry"]) for key, item in document.items()}
    return entries if shape is dict else [{"id": key} | one for key, one in entries.items()]


class NativeCase(ContractCase):
    shape = list

    def setUp(self):
        super().setUp()
        self.issues = Mock()
        self.reload = AsyncMock()
        self.hass = SimpleNamespace(is_stopping=False, state="running", bus=SimpleNamespace(async_listen=Mock(return_value=Mock())),
                                    config=SimpleNamespace(path=lambda name: str(self.root / name)),
                                    services=SimpleNamespace(has_service=Mock(return_value=True), async_call=self.reload))
        self.panel = load(self.issues)
        self.file = self.root / f"{self.section}.yaml"

    def definition(self):
        return self.panel.section.sections(self.panel.Home(self.hass))[self.section]

    def edit(self, document, comment=""):
        """An edit in the home's own editor, or by hand with a comment."""
        self.file.write_text(comment + json.dumps(document))

    def written(self):
        return json.loads(self.file.read_text())

    def declare(self, entries, secrets=None):
        super().declare(declared(entries), secrets)

    def kept(self):
        return [in_file(json.loads(text), type(self).shape) for text in self.preserved()]

    async def exported(self):
        with zipfile.ZipFile(io.BytesIO(self.store.export_package(actual=await self.runner.actual()))) as archive:
            names = archive.namelist()
            errors = json.loads(archive.read("export-errors.json")) if "export-errors.json" in names else {}
            name = f"{self.section}/{self.document}"
            return in_file(json.loads(archive.read(name)), type(self).shape) if name in names else None, errors


class AutomationsTest(NativeCase):
    section, document = "automations", "automations.json"

    async def installed(self, *entries):
        self.edit([])
        self.declare(list(entries))
        await self.start()
        self.reload.reset_mock()

    async def test_applies_each_entry_and_leaves_the_others_alone(self):
        self.edit([entry("home"), {"alias": "Without an ID"}])
        self.declare([entry("1"), entry("2")])
        await self.start()
        self.assertEqual(self.written(), [entry("home"), {"alias": "Without an ID"}, entry("1"), entry("2")])
        self.reload.assert_awaited_with("automation", "reload", {}, blocking=True)
        self.assertEqual((self.runner.pending, self.problems(), self.preserved()), ([], [], []))
        self.logger.info.assert_called_with("Item changed", extra={"section": "automations", "change": "written"})

    async def test_a_file_that_has_the_entry_as_wanted_keeps_its_text(self):
        self.edit([entry("1")], "# By hand\n")
        before = self.file.read_bytes()
        self.declare([entry("1")])
        await self.start()
        self.assertEqual((self.file.read_bytes(), self.preserved(), self.runner.pending), (before, [], []))

    async def test_a_repeated_start_calls_nothing_and_keeps_edits(self):
        await self.installed(entry("1"), entry("2"))
        self.edit([entry("2", "Edited"), entry("new")])
        before = self.file.read_bytes()
        await self.start()
        self.reload.assert_not_awaited()
        self.assertEqual(self.file.read_bytes(), before)

    async def test_only_the_changed_entry_is_written(self):
        await self.installed(entry("1"), entry("2"))
        self.edit([entry("1"), entry("home"), entry("2", "Edited")])
        self.declare([entry("1", "Changed"), entry("2")])
        await self.start()
        self.assertEqual(self.written(), [entry("1", "Changed"), entry("home"), entry("2", "Edited")])
        self.assertEqual(self.preserved(), [])

    async def test_the_contract_wins_a_conflict_and_the_edit_is_kept(self):
        await self.installed(entry("1"), entry("2"))
        self.edit([entry("1", "Edited"), entry("2")])
        self.declare([entry("1", "Changed"), entry("2")])
        await self.start()
        self.assertEqual(self.written(), [entry("1", "Changed"), entry("2")])
        self.assertEqual(self.kept(), [[entry("1", "Edited")]])

    async def test_a_removal_deletes_only_the_declared_entry(self):
        await self.installed(entry("1"), entry("2"), entry("3"))
        self.edit([entry("1"), entry("home"), entry("2", "Edited")])
        self.declare([entry("1")])
        await self.start()
        self.assertEqual(self.written(), [entry("1"), entry("home")])
        self.assertEqual(self.kept(), [[entry("2", "Edited")]])
        self.declare([])
        await self.start()
        self.assertEqual(self.written(), [entry("home")])

    async def test_a_section_without_its_folder_is_no_longer_managed(self):
        await self.installed(entry("1"))
        (self.contract / "desired/automations/automations.json").unlink()
        (self.contract / "desired/automations").rmdir()
        await self.start()
        self.assertEqual(self.written(), [entry("1")])

    async def test_a_reset_home_keeps_a_copy_of_what_its_file_had(self):
        await self.installed(entry("1"))
        self.edit([entry("1", "Edited")])
        await self.start(owner="created")
        self.assertEqual(self.written(), [entry("1")])
        self.assertEqual(self.kept(), [[entry("1", "Edited")]])

    async def test_waits_until_the_home_can_load_the_file(self):
        self.hass.services.has_service.return_value = False
        self.edit([])
        self.declare([entry("1")])
        await self.start()
        self.reload.assert_not_awaited()
        self.assertEqual((len(self.runner.pending), self.problems()), (1, []))
        self.hass.services.has_service.return_value = True
        registered = dict(call.args for call in self.hass.bus.async_listen.call_args_list)["service_registered"]
        await registered(SimpleNamespace(data={"domain": "automation", "service": "reload"}))
        self.reload.assert_awaited_once()
        self.assertEqual(self.runner.pending, [])

    async def test_a_failed_reload_stays_pending_and_is_reported(self):
        self.edit([])
        self.declare([entry("1")])
        self.reload.side_effect = RuntimeError("Not loaded")
        await self.start()
        self.assertEqual(self.problems(), [{"item": "1", "error": "Not loaded"}])
        self.logger.info.assert_called_once_with("Item changed", extra={"section": "automations", "change": "written"})
        self.reload.side_effect = None
        await self.start()
        self.assertEqual((self.problems(), self.runner.pending, self.written()), ([], [], [entry("1")]))

    async def test_an_interruption_before_the_record_applies_the_entry_again(self):
        self.edit([])
        self.declare([entry("1")])
        await self.start(saved=False)
        self.runner = None
        await self.start()
        self.assertEqual((self.written(), self.preserved(), self.runner.pending), ([entry("1")], [], []))

    async def test_an_unreadable_file_is_reported_and_left_alone(self):
        self.file.write_text("[!secret example")
        self.declare([entry("1")])
        await self.start()
        self.assertEqual(self.file.read_text(), "[!secret example")
        self.assertEqual(self.problems(), [{"item": "1", "error": "Invalid YAML document."}])
        self.assertEqual(await self.exported(), (None, {"automations": "Invalid YAML document."}))

    async def test_an_entry_the_file_has_twice_is_reported_and_left_alone(self):
        self.edit([entry("1", "First"), entry("1", "Second")])
        before = self.file.read_bytes()
        self.declare([entry("1")])
        await self.start()
        self.assertEqual(self.file.read_bytes(), before)
        self.assertIn("more than once", self.problems()[0]["error"])
        self.assertEqual(self.preserved(), [])

    async def test_an_edit_made_just_before_the_change_is_kept(self):
        await self.installed(entry("1"))
        self.declare([entry("1", "Changed")])
        original = self.panel.store.PanelStore.edit_entry

        def edited_meanwhile(store, *arguments):
            self.edit([entry("1", "Edited")])
            return original(store, *arguments)

        with patch.object(self.panel.store.PanelStore, "edit_entry", edited_meanwhile):
            await self.start()
        self.assertEqual(self.written(), [entry("1", "Edited")])
        self.assertEqual(self.problems(), [{"item": "1", "error": "The entry was edited just now."}])
        await self.runner.attempt()
        self.assertEqual((self.written(), self.kept()), ([entry("1", "Changed")], [[entry("1", "Edited")]]))

    async def test_the_file_keeps_its_mode(self):
        self.edit([])
        self.file.chmod(0o644)
        self.declare([entry("1")])
        await self.start()
        self.assertEqual((self.written(), self.file.stat().st_mode & 0o777), ([entry("1")], 0o644))

    async def test_nothing_is_replaced_when_its_copy_cannot_be_kept(self):
        self.edit([entry("1", "Edited")])
        self.declare([entry("1")])
        with patch.object(self.panel.store.PanelStore, "preserve_conflict", side_effect=PermissionError(13, "Permission denied")):
            await self.start()
        self.assertEqual(self.written(), [entry("1", "Edited")])
        self.assertEqual(len(self.problems()), 1)

    async def test_comments_that_writing_would_lose_are_kept_in_a_copy(self):
        self.edit([entry("home", "#1")], "# By hand\n")
        self.declare([entry("1")])
        await self.start()
        self.assertEqual(self.written(), [entry("home", "#1"), entry("1")])
        # The copy is the home's own file, comments included.
        version, = self.store.conflict_versions(self.section)
        self.assertEqual(self.store.kept(self.section, version)[2]["automations.yaml"].splitlines()[0], b"# By hand")
        self.declare([entry("1", "Changed")])
        await self.start()
        self.assertEqual(len(self.store.conflict_versions(self.section)), 1)

    async def test_an_export_names_the_entries_it_cannot_have(self):
        await self.installed(entry("1"))
        self.edit([entry("1"), {"alias": "Without an ID"}, "text", entry("2", "Twice"), entry("2", "Twice too")])
        self.assertEqual(await self.exported(), ([entry("1")], {}))
        self.assertEqual(await self.runner.left_out(), {"automations": [{"item": name, "options": ["id"]} for name in ("Without an ID", "3", "Twice", "Twice too")]})

    async def test_the_order_of_a_mapping_is_kept_and_a_change_of_it_is_one(self):
        ordered = {"id": "1", "variables": {"second": 1, "first": "{{ second }}"}}
        await self.installed(ordered)
        self.assertEqual(list(self.written()[0]["variables"]), ["second", "first"])
        self.declare([{"id": "1", "variables": {"first": "{{ second }}", "second": 1}}])
        await self.start()
        self.assertEqual(list(self.written()[0]["variables"]), ["first", "second"])

    def test_an_entry_is_yaml_text_without_its_id(self):
        validate = self.definition().validate
        validate(json.dumps(declared([entry("1")])).encode())
        for document in ([], {"1": entry("1")}, {"1": {"entry": entry("1")}}, {"1": {"entry": json.dumps(entry("1"))}}, {"1": {"entry": "[]"}}, {"1": {"entry": "{"}},
                         {"": {"entry": "{}"}}, {"1": {"entry": "{}", "id": "1"}}):
            with self.subTest(document=document), self.assertRaises(ValueError):
                validate(json.dumps(document).encode())

    async def test_an_export_has_the_whole_file_and_what_is_pending(self):
        await self.installed(entry("1"))
        self.edit([entry("1", "Edited"), entry("home")])
        self.assertEqual(await self.exported(), ([entry("1", "Edited"), entry("home")], {}))
        self.hass.services.has_service.return_value = False
        self.declare([entry("1"), entry("2")])
        await self.start()
        self.edit([entry("1", "Edited"), entry("home")])
        self.assertEqual(await self.exported(), ([entry("1", "Edited"), entry("home"), entry("2")], {}))

    async def test_an_export_has_the_words_of_the_contract_for_what_did_not_change(self):
        text = lambda alias: "# Why it is so.\n" + json.dumps({"alias": alias}, indent=2)
        contract = {key: {"entry": text("Example")} for key in ("1", "2")}
        self.edit([])
        ContractCase.declare(self, contract)
        await self.start()
        self.edit([entry("1"), entry("2", "Edited")])
        exported = json.loads((await self.runner.actual())[self.section])
        self.assertEqual(exported, {"1": contract["1"], "2": {"entry": json.dumps({"alias": "Edited"})}})
        self.assertEqual(self.store.export_info("")["base"], {self.section: contract})
        # Other words for the same change nothing in the home, and are the base from then on.
        self.edit([entry("1"), entry("2")])
        before = self.file.read_bytes()
        ContractCase.declare(self, declared([entry("1"), entry("2")]))
        await self.start()
        self.assertEqual((self.file.read_bytes(), self.runner.pending, self.store.statuses()[self.section]["status"]), (before, [], "consistent"))
        self.assertEqual(self.store.export_info("")["base"], {self.section: declared([entry("1"), entry("2")])})

    async def test_an_export_leaves_out_an_entry_that_waits_to_be_removed(self):
        await self.installed(entry("1"), entry("2"))
        self.declare([entry("2")])
        with patch.object(self.panel.store.PanelStore, "edit_entry", side_effect=PermissionError(13, "Permission denied")):
            await self.start()
        self.assertEqual((self.written(), await self.exported()), ([entry("1"), entry("2")], ([entry("2")], {})))

    async def test_the_status_compares_the_file_with_the_contract(self):
        await self.installed(entry("1"))
        self.assertEqual(self.store.statuses()["automations"]["status"], "consistent")
        self.edit([entry("1"), entry("home"), {"alias": "Without an ID"}])
        self.assertEqual(self.store.statuses()["automations"], {"status": "modified", "conflicts": []})

    async def test_a_home_without_automations_or_contract_is_consistent(self):
        await self.start(contract=False)
        self.assertEqual(self.store.statuses()["automations"]["status"], "consistent")

    async def test_the_panel_does_not_save_the_file(self):
        await self.installed(entry("1"))
        with self.assertRaisesRegex(ValueError, "Home Assistant editor"):
            self.store.save(self.section, self.document, b"[]", self.store.current_revision(self.section, self.document))

    async def test_an_invalid_contract_changes_nothing(self):
        await self.installed(entry("1"))
        ContractCase.declare(self, [{"alias": "Without an ID"}])
        await self.start()
        self.assertEqual(self.written(), [entry("1")])
        self.assertEqual(self.problems(), [{"error": "Every entry needs an id and its YAML text."}])


class ScriptsTest(NativeCase):
    section, document, shape = "scripts", "scripts.json", dict

    async def test_entries_are_told_apart_by_name(self):
        self.edit({"home": {"sequence": []}, "example": {"alias": "Edited"}})
        self.declare({"example": {"alias": "Example"}})
        await self.start()
        self.assertEqual(self.written(), {"home": {"sequence": []}, "example": {"alias": "Example"}})
        self.assertEqual(self.kept(), [{"example": {"alias": "Edited"}}])
        self.reload.assert_awaited_once_with("script", "reload", {}, blocking=True)
        self.declare({})
        await self.start()
        self.assertEqual(self.written(), {"home": {"sequence": []}})


if __name__ == "__main__":
    unittest.main()
