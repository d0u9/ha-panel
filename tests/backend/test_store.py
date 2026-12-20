"""Storage and contract tests with invented data."""

from concurrent.futures import ThreadPoolExecutor
import importlib.util
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location("panel_store", ROOT / "integration/ha_panel/store.py")
store_module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(store_module)
PanelStore = store_module.PanelStore
Conflict = store_module.Conflict
InvalidData = store_module.InvalidData
SAMPLES = ROOT / "contracts/homedash/layout"


class StoreTest(unittest.TestCase):
    def setUp(self):
        self.directory = TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        root = Path(self.directory.name).resolve()
        self.section = root / "environment"
        self.section.mkdir()
        self.layout = self.section / "layout.json"
        self.initial = (SAMPLES / "valid/home.json").read_bytes()
        self.layout.write_bytes(self.initial)
        (self.section / "floorplan.svg").write_text("<svg/>")
        self.store = PanelStore(root)

    def changed(self, coordinate):
        value = json.loads(self.initial)
        value["items"][0]["x"] = coordinate
        return json.dumps(value).encode()

    def test_restart_reads_saved_document(self):
        _, version, _ = self.store.read("environment", "layout.json")
        saved = self.changed(0.7)
        new_version = self.store.save("environment", "layout.json", saved, version)
        restarted = PanelStore(self.section.parent)
        self.assertEqual(restarted.read("environment", "layout.json")[:2], (saved, new_version))

    def test_competing_saves_only_one_succeeds(self):
        _, version, _ = self.store.read("environment", "layout.json")

        def write(coordinate):
            try:
                return self.store.save("environment", "layout.json", self.changed(coordinate), version)
            except Conflict:
                return None

        with ThreadPoolExecutor(2) as pool:
            results = list(pool.map(write, [0.1, 0.2]))
        self.assertEqual(sum(value is not None for value in results), 1)
        self.assertIn(self.layout.read_bytes(), [self.changed(0.1), self.changed(0.2)])

    def test_invalid_document_and_image_writes_are_rejected(self):
        _, version, _ = self.store.read("environment", "layout.json")
        with self.assertRaises(InvalidData):
            self.store.save("environment", "layout.json", b"{}", version)
        with self.assertRaises(FileNotFoundError):
            self.store.save("environment", "floorplan.svg", b"<svg/>", version)
        self.assertEqual(self.layout.read_bytes(), self.initial)

    def test_path_traversal_and_symlinks_are_rejected(self):
        outside = self.section.parent / "outside.svg"
        outside.write_text("<svg/>")
        (self.section / "linked.svg").symlink_to(outside)
        for name in ("../outside.svg", "linked.svg"):
            with self.subTest(name=name), self.assertRaises(FileNotFoundError):
                self.store.read("environment", name)

    def test_layout_cannot_reference_itself_as_the_floor_plan(self):
        _, version, _ = self.store.read("environment", "layout.json")
        value = json.loads(self.initial)
        value["floorplan"]["file"] = "layout.json"
        with self.assertRaises(InvalidData):
            self.store.save("environment", "layout.json", json.dumps(value).encode(), version)
        self.assertEqual(self.layout.read_bytes(), self.initial)

    def test_policy_defaults_without_writing_and_saves_conditionally(self):
        section, filename = store_module.POLICY_SECTION, store_module.POLICY_FILE
        content, version, _ = self.store.read(section, filename)
        self.assertEqual(content, b"[]")
        self.assertFalse((self.section.parent / section).exists())
        rule = {"ref": {"domain": "sensor", "platform": "example", "uniqueId": "example-unique"}, "hidden": True}
        saved = json.dumps([rule]).encode()
        new_version = self.store.save(section, filename, saved, version)
        self.assertEqual(PanelStore(self.section.parent).read(section, filename)[:2], (saved, new_version))
        with self.assertRaises(Conflict):
            self.store.save(section, filename, b"[]", version)
        with self.assertRaises(InvalidData):
            self.store.save(section, filename, json.dumps([rule, rule]).encode(), new_version)
        self.assertEqual(self.store.read(section, filename)[0], saved)

    def test_policy_rejects_invalid_settings_and_symlinks(self):
        section, filename = store_module.POLICY_SECTION, store_module.POLICY_FILE
        _, version, _ = self.store.read(section, filename)
        for rule in (
            {"ref": {"entityId": "future.example"}, "settings": {"name": "Example"}},
            {"ref": {"domain": "sensor", "platform": "example", "uniqueId": "example"}, "settings": {"new_entity_id": None}},
            {"ref": {"entityId": "invalid"}, "hidden": True},
        ):
            with self.subTest(rule=rule), self.assertRaises(InvalidData):
                self.store.save(section, filename, json.dumps([rule]).encode(), version)
        (self.section.parent / section).symlink_to(self.section, target_is_directory=True)
        with self.assertRaises(FileNotFoundError):
            self.store.save(section, filename, b"[]", version)

    def test_mqtt_policy_accepts_independent_runtime_rules_and_rejects_topic_conflicts(self):
        section, filename = store_module.POLICY_SECTION, store_module.POLICY_FILE
        _, version, _ = self.store.read(section, filename)
        mqtt = {"enabled": True, "topic": "hub/example", "attributeNames": ["unit_of_measurement"],
                "trigger": {"kind": "interval", "seconds": 60}, "qos": 1, "retain": True,
                "historySeconds": [3600]}
        rule = {"ref": {"entityId": "sensor.example"}, "hidden": True, "mqtt": mqtt}
        content = json.dumps([rule]).encode()
        version = self.store.save(section, filename, content, version)
        self.assertEqual(self.store.read(section, filename)[0], content)
        for invalid in (
            [rule, {"ref": {"entityId": "sensor.example_other"}, "mqtt": mqtt}],
            [{**rule, "mqtt": {**mqtt, "topic": "hub/#"}}],
            [{**rule, "mqtt": {**mqtt, "trigger": {"kind": "interval", "seconds": 0}}}],
        ):
            with self.assertRaises(InvalidData):
                self.store.save(section, filename, json.dumps(invalid).encode(), version)

    def test_shared_layout_contract(self):
        for path in (SAMPLES / "valid").glob("*.json"):
            with self.subTest(path=path.name):
                store_module.validate_layout(path.read_bytes())
        for path in (SAMPLES / "invalid").glob("*.json"):
            with self.subTest(path=path.name), self.assertRaises(InvalidData):
                store_module.validate_layout(path.read_bytes())


if __name__ == "__main__":
    unittest.main()
