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

    def test_registry_accepts_its_contract_and_rejects_the_rest(self):
        section, filename = store_module.REGISTRY_SECTION, store_module.REGISTRY_FILE
        _, version, _ = self.store.read(section, filename)
        device = {"ref": {"identifier": ["example", "node-1"]}, "area_id": "area_a"}
        valid = {"areas": {"area_a": {"name": "Area A"}}, "labels": {}, "devices": [device]}
        version = self.store.save(section, filename, json.dumps(valid).encode(), version)
        for document in (
            dict(valid, areas={"Area A": {"name": "Area A"}}),
            dict(valid, labels={"label_a": {"name": " "}}),
            dict(valid, devices=[device, device]),
            dict(valid, devices=[{"ref": {"identifier": ["example", "node-1"]}}]),
            dict(valid, devices=[{"ref": {"serial": ["example", "1"]}, "name": "Example"}]),
            {"areas": {}, "labels": {}},
        ):
            with self.subTest(document=document), self.assertRaises(InvalidData):
                self.store.save(section, filename, json.dumps(document).encode(), version)

    def test_http_accepts_its_contract_and_rejects_the_rest(self):
        section, filename = store_module.HTTP_SECTION, store_module.HTTP_FILE
        _, version, _ = self.store.read(section, filename)
        valid = {"use_x_forwarded_for": True, "trusted_proxies": ["10.0.0.0/24", "fd00::1/128"]}
        version = self.store.save(section, filename, json.dumps(valid).encode(), version)
        for document in (
            dict(valid, trusted_proxies=["10.0.0.5/24"]),
            dict(valid, trusted_proxies=["proxy.example"]),
            dict(valid, use_x_forwarded_for="yes"),
            {"trusted_proxies": ["10.0.0.0/24"]},
            dict(valid, server_port=8124),
        ):
            with self.subTest(document=document), self.assertRaises(InvalidData):
                self.store.save(section, filename, json.dumps(document).encode(), version)

    def test_esphome_accepts_its_contract_and_rejects_the_rest(self):
        section, filename = store_module.ESPHOME_SECTION, store_module.ESPHOME_FILE
        _, version, _ = self.store.read(section, filename)
        device = {"mac": "aa:bb:cc:dd:ee:01", "host": "192.0.2.10", "port": 6053, "allow_actions": True}
        version = self.store.save(section, filename, json.dumps({"devices": [device]}).encode(), version)
        for document in (
            {"devices": [dict(device, mac="AA:BB:CC:DD:EE:01")]},
            {"devices": [device, dict(device, host="192.0.2.11")]},
            {"devices": [dict(device, port=70000)]},
            {"devices": [dict(device, key="secret")]},
            {"devices": [dict(device, allow_actions="yes")]},
            {"devices": []} | {"extra": 1},
        ):
            with self.subTest(document=document), self.assertRaises(InvalidData):
                self.store.save(section, filename, json.dumps(document).encode(), version)

    def test_legacy_mqtt_policy_requires_migration(self):
        section, filename = store_module.POLICY_SECTION, store_module.POLICY_FILE
        _, version, _ = self.store.read(section, filename)
        rule = {"ref": {"entityId": "sensor.example"}, "mqtt": {"enabled": True}}
        with self.assertRaisesRegex(InvalidData, "Legacy MQTT rules must be migrated"):
            self.store.save(section, filename, json.dumps([rule]).encode(), version)
        self.assertEqual(self.store.read(section, filename)[1], version)

    def test_shared_layout_contract(self):
        for path in (SAMPLES / "valid").glob("*.json"):
            with self.subTest(path=path.name):
                store_module.validate_layout(path.read_bytes())
        for path in (SAMPLES / "invalid").glob("*.json"):
            with self.subTest(path=path.name), self.assertRaises(InvalidData):
                store_module.validate_layout(path.read_bytes())


if __name__ == "__main__":
    unittest.main()


class DesiredPackageTest(unittest.TestCase):
    def setUp(self):
        self.directory = TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        base = Path(self.directory.name).resolve()
        self.store = PanelStore(base / "data")
        self.desired = base / "desired" / "environment"
        self.desired.mkdir(parents=True)
        self.layout = (SAMPLES / "valid/home.json").read_bytes()
        (self.desired / "layout.json").write_bytes(self.layout)
        (self.desired / "floorplan.svg").write_text("<svg/>")

    def test_fresh_store_loads_package(self):
        report = self.store.apply_desired(self.desired.parent)
        self.assertEqual(report["environment"], "applied")
        self.assertEqual(self.store.read("environment", "layout.json")[0], self.layout)

    def test_unchanged_package_keeps_live_edit(self):
        self.store.apply_desired(self.desired.parent)
        _, current, _ = self.store.read("environment", "layout.json")
        edited = json.loads(self.layout)
        edited["items"][0]["x"] = 0.5
        self.store.save("environment", "layout.json", json.dumps(edited).encode(), current)
        report = self.store.apply_desired(self.desired.parent)
        self.assertEqual(report["environment"], "unchanged")
        self.assertEqual(json.loads(self.store.read("environment", "layout.json")[0])["items"][0]["x"], 0.5)

    def test_changed_package_overrides_live_edit(self):
        self.store.apply_desired(self.desired.parent)
        changed = json.loads(self.layout)
        changed["items"][0]["x"] = 0.25
        (self.desired / "layout.json").write_bytes(json.dumps(changed).encode())
        self.assertEqual(self.store.apply_desired(self.desired.parent)["environment"], "applied")
        self.assertEqual(json.loads(self.store.read("environment", "layout.json")[0])["items"][0]["x"], 0.25)

    def test_invalid_section_fails_alone_and_retries(self):
        (self.desired / "layout.json").write_bytes(b"{}")
        policy = self.desired.parent / "entity-manager"
        policy.mkdir()
        policy_file = store_module.POLICY_FILE
        (policy / policy_file).write_bytes(store_module.EMPTY_POLICY)
        report = self.store.apply_desired(self.desired.parent)
        self.assertTrue(report["environment"].startswith("failed"))
        self.assertEqual(report["entity-manager"], "applied")
        self.assertTrue(self.store.apply_desired(self.desired.parent)["environment"].startswith("failed"))

    def test_export_round_trips_through_desired(self):
        import zipfile, io
        self.store.apply_desired(self.desired.parent)
        package = self.store.export_package()
        with zipfile.ZipFile(io.BytesIO(package)) as archive:
            names = archive.namelist()
            self.assertNotIn(store_module.APPLIED_FILE, " ".join(names))
            target = Path(self.directory.name).resolve() / "restored"
            archive.extractall(target)
        fresh = PanelStore(Path(self.directory.name).resolve() / "fresh")
        self.assertEqual(fresh.apply_desired(target)["environment"], "applied")
        self.assertEqual(fresh.read("environment", "layout.json")[0], self.layout)
        self.assertEqual(fresh.read("environment", "floorplan.svg")[0], b"<svg/>")

    def test_invalid_document_writes_no_asset(self):
        (self.desired / "layout.json").write_bytes(b"{}")
        self.store.apply_desired(self.desired.parent)
        self.assertIsNone(self.store.current_revision("environment", "floorplan.svg"))

    def test_corrupt_applied_record_reapplies(self):
        self.store.apply_desired(self.desired.parent)
        (self.store.root / store_module.APPLIED_FILE).write_text("{")
        report = self.store.apply_desired(self.desired.parent)
        self.assertTrue(report[store_module.APPLIED_FILE].startswith("failed"))
        self.assertEqual(report["environment"], "applied")

    def test_unreadable_file_fails_section_only(self):
        unreadable = self.desired / "floorplan.svg"
        unreadable.chmod(0)
        self.addCleanup(unreadable.chmod, 0o644)
        report = self.store.apply_desired(self.desired.parent)
        self.assertTrue(report["environment"].startswith("failed: PermissionError"))
