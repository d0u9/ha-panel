"""Merge invented exports into invented contracts, with neither Home Assistant nor a YAML module."""

import importlib
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
from types import ModuleType
import unittest
from unittest.mock import patch
import zipfile

ROOT = Path(__file__).resolve().parents[2]
package = ModuleType("import_ha_panel")
package.__path__ = [str(ROOT / "integration/ha_panel")]
with patch.dict(sys.modules, {package.__name__: package, "yaml": None, "homeassistant": None}):
    command = importlib.import_module("import_ha_panel.import_export")
    store = importlib.import_module("import_ha_panel.store")

MADE_AT = "2026-01-02T03:04:05+00:00"
LAYOUT = (ROOT / "contracts/homedash/layout/valid/home.json").read_text()
ENTITY = "sensor/example/one"


class ImportTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name).resolve()
        self.archive, self.contract, self.result = self.root / "export.zip", self.root / "contract", self.root / "result.json"
        (self.contract / "desired").mkdir(parents=True)

    def declare(self, **documents):
        for section, document in documents.items():
            self.write(section, command.DEFINITIONS[section].document, json.dumps(document))

    def write(self, section, name, content):
        path = self.contract / "desired" / section / name
        path.parent.mkdir(exist_ok=True)
        path.write_text(content)

    def export(self, base, home, files=(), **more):
        """An export of a home these documents were deployed to and that has those now."""
        with zipfile.ZipFile(self.archive, "w") as archive:
            for section, document in home.items():
                archive.writestr(f"{section}/{command.DEFINITIONS[section].document}", json.dumps(document))
            for name, content in {"export.json": json.dumps({"exportedAt": MADE_AT, "base": base}), "secrets-required": "", **dict(files), **more}.items():
                archive.writestr(name, content)

    def merged(self, *texts):
        return command.merge_export(self.archive, self.contract, texts)

    def test_only_what_the_home_changed_is_brought_onto_the_contract(self):
        entry = lambda text: {"entry": text}
        base = {"labels": {"old_name": {"name": "Old name"}}, "automations": {"1": entry("a: 1 # why"), "gone": entry("b: 1")}}
        home = {"labels": {"old_name": {"name": "Old name"}, "made": {"name": "Made"}}, "automations": {"1": entry("a: 1 # why"), "new": entry("c: 1")}, "scripts": {"added": entry("d: 1")}}
        self.export(base, home)
        # Renamed and reworded in the contract since: an old export must not undo that.
        self.declare(labels={"new_name": {"name": "New name"}}, automations={"1": entry("a: 2"), "gone": entry("b: 1"), "later": entry("e: 1")})
        result = self.merged()
        self.assertEqual(result["documents"], {"labels": {"new_name": {"name": "New name"}, "made": {"name": "Made"}}, "scripts": {"added": entry("d: 1")},
                                               "automations": {"1": entry("a: 2"), "later": entry("e: 1"), "new": entry("c: 1")}})
        self.assertEqual(result["present"], {"labels": {"new_name": {"name": "New name"}}, "scripts": {}, "automations": {"1": entry("a: 2"), "gone": entry("b: 1"), "later": entry("e: 1")}})
        self.assertEqual((result["clashes"], result["exportedAt"]), ([], MADE_AT))
        self.assertEqual({(change["section"], change["item"], change["change"]) for change in result["changes"]},
                         {("labels", "label made", "added"), ("scripts", "added", "added"), ("automations", "gone", "removed"), ("automations", "new", "added")})

    def test_what_both_changed_is_asked_and_stays(self):
        self.export({"areas": {"a": {"name": "One"}, "b": {"name": "Two"}}}, {"areas": {"a": {"name": "Home"}}})
        self.declare(areas={"a": {"name": "Contract"}, "b": {"name": "Changed"}})
        result = self.merged()
        self.assertEqual(result["clashes"], [{"section": "areas", "item": "area a", "field": "name", "home": "Home", "contract": "Contract"},
                                             {"section": "areas", "item": "area b", "field": None, "home": None, "contract": {"name": "Changed"}}])
        self.assertEqual((result["changes"], result["documents"]), ([], {}))

    def test_a_device_the_contract_gave_another_identifier_is_the_same_one(self):
        device = {"ref": {"connection": ["mac", "02:00:00:00:00:0a"]}, "integration": "esphome", "labels": ["a"]}
        self.export({"devices": {"old": device}}, {"devices": {"old": device | {"labels": ["a", "b"]}}})
        self.declare(devices={"new": device | {"name": "Desk"}})
        self.assertEqual(self.merged()["documents"], {"devices": {"new": device | {"name": "Desk", "labels": ["a", "b"]}}})

    def test_an_entity_id_the_home_made_up_is_taken_only_when_something_names_it(self):
        ids = {f"sensor/example/{name}": {"new_entity_id": f"sensor.example_{name}"} for name in ("one", "two", "three", "four", "five")}
        ids["sensor/example/four"]["labels"] = ["a"]
        self.export({"entities": {"sensor/example/five": ids["sensor/example/five"]}}, {"entities": ids, "automations": {"1": {"entry": "x: '{{ states.sensor.example_one.state }}'"}}})
        self.declare(entities={"sensor/example/five": ids["sensor/example/five"]})
        result = self.merged("source: sensor.example_two\nsensor.example_threefold")
        self.assertEqual(result["documents"]["entities"], {name: ids[name] for name in ("sensor/example/one", "sensor/example/two", "sensor/example/five")} | {"sensor/example/four": {"labels": ["a"]}})
        self.assertEqual(result["unusedEntityIds"], ["sensor.example_four", "sensor.example_three"])

    def test_the_files_of_a_section_without_items_are_taken_as_a_whole(self):
        packages = store.PanelStore(self.root, command.DEFINITIONS)
        moved = json.loads(LAYOUT)
        moved["items"][0]["x"] = 0.5
        image, document = moved["floorplan"]["file"], command.DEFINITIONS["environment"].document
        revision = lambda layout: packages.content_revision("environment", {document: json.dumps(layout).encode(), image: b"<svg/>"})
        original, names = json.loads(LAYOUT), sorted((image, document))
        for base, contract, expected in ((revision(original), original, ({"environment": names}, 0)), (revision(moved), original, ({}, 0)), (None, None, ({"environment": names}, 0)),
                                         (revision(original), moved | {"items": []}, ({}, 1)), (revision(original), moved, ({}, 0))):
            with self.subTest(base=base, contract=contract):
                self.export({"environment": base}, {"environment": moved}, {f"environment/{image}": "<svg/>"})
                if contract:
                    self.write("environment", document, json.dumps(contract, indent=1))
                    self.write("environment", image, "<svg/>")
                    # A file the layout does not name is no part of it.
                    self.write("environment", "other.svg", "<svg/>")
                else:
                    for path in (self.contract / "desired/environment").iterdir():
                        path.unlink()
                result = self.merged()
                self.assertEqual((result["files"], len(result["clashes"])), expected)

    def test_a_section_the_home_cannot_tell_is_named_and_left_alone(self):
        self.export({"labels": {"b": {"name": "Two"}}, "areas": {"a": {"name": "One"}}}, {}, **{"export-errors.json": '{"areas": "unreadable"}', "not-exported.json": '{"devices": []}'})
        self.declare(areas={"a": {"name": "One"}}, labels={"b": {"name": "Two"}})
        result = self.merged()
        self.assertEqual((result["changes"], result["unreadable"], result["notExported"]), ([], {"areas": "unreadable"}, {"devices": []}))

    def test_it_runs_from_the_release_package_without_its_entry_point(self):
        shutil.copytree(ROOT / "integration/ha_panel", self.root / "ha_panel", ignore=lambda folder, names: {"__pycache__"} | ({"__init__.py"} if Path(folder).name == "ha_panel" else set()))
        self.export({}, {"areas": {"a": {"name": "One"}}})
        subprocess.run([sys.executable, "-B", "-m", "ha_panel.import_export", self.archive, self.contract, self.result], cwd=self.root, check=True, capture_output=True)
        self.assertEqual(json.loads(self.result.read_text())["documents"], {"areas": {"a": {"name": "One"}}})

    def run_command(self, *options):
        command.main([str(self.archive), str(self.contract), str(self.result), *options])
        return json.loads(self.result.read_text())

    def test_the_command_writes_the_result_and_refuses_what_it_cannot_tell(self):
        self.export({}, {"areas": {"a": {"name": "One"}}, "entities": {ENTITY: {"new_entity_id": "sensor.one"}}})
        texts = self.root / "helpers.yaml"
        texts.write_text("source: sensor.one")
        result = self.run_command("--after", MADE_AT, "--mentions", str(texts))
        self.assertEqual(result["documents"], {"areas": {"a": {"name": "One"}}, "entities": {ENTITY: {"new_entity_id": "sensor.one"}}})
        self.result.unlink()
        with self.assertRaisesRegex(SystemExit, "later export"):
            self.run_command("--after", "2026-01-02T03:04:06+00:00")
        self.export(None, {}, {"export.json": json.dumps({"exportedAt": MADE_AT, "base": None, "error": "Not readable."})})
        with self.assertRaisesRegex(SystemExit, "last deployed.*Not readable"):
            self.run_command()
        for files in ({"future/one.json": "{}"}, {"areas/areas.json": "[]"}, {"export.json": "{}"}, {"export.json": '{"exportedAt": "soon", "base": {}}'},
                      {"export.json": json.dumps({"exportedAt": MADE_AT, "base": []})}):
            with self.subTest(files=files):
                self.export({}, {}, files)
                with self.assertRaises(SystemExit):
                    self.run_command()
        self.archive.write_bytes(b"no archive")
        with self.assertRaisesRegex(SystemExit, "no full export"):
            self.run_command()
        self.assertFalse(self.result.exists())


if __name__ == "__main__":
    unittest.main()
