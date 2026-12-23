"""Storage and contract tests with invented data."""

from concurrent.futures import ThreadPoolExecutor
import io
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
from types import ModuleType
from unittest.mock import patch
import unittest
import zipfile

ROOT = Path(__file__).resolve().parents[2]
package = ModuleType("store_ha_panel")
package.__path__ = [str(ROOT / "integration/ha_panel")]
sys.modules[package.__name__] = package

from store_ha_panel import entity_policy, environment, http_policy, registry_policy, store as store_module  # noqa: E402

SECTIONS = {module.SECTION: module.DEFINITION for module in (environment, entity_policy, registry_policy, http_policy)}
Conflict = store_module.Conflict
InvalidData = store_module.InvalidData
SAMPLES = ROOT / "contracts/homedash/layout"


def PanelStore(root, sections=None):
    return store_module.PanelStore(root, SECTIONS | (sections or {}))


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

    def test_a_rejected_layout_says_what_is_wrong(self):
        for field, value, reason in (("file", "../plan.png", "Invalid image filename."), ("width", 0, "Invalid image dimensions.")):
            document = json.loads(self.initial)
            document["floorplan"][field] = value
            with self.assertRaisesRegex(InvalidData, reason):
                environment.validate_layout(json.dumps(document).encode())

    def test_unusable_applied_record_refuses_a_projected_save_before_writing(self):
        store = PanelStore(self.section.parent, {"example": store_module.Section(
            "example.json", lambda _: None, default=b"{}", project_actual=lambda content: content)})
        for record in ("{", '{"example": "0123"}'):
            (store.root / store_module.APPLIED_FILE).write_text(record)
            with self.assertRaises(InvalidData):
                store.save("example", "example.json", b'{"a": 1}', store_module.revision(b"{}"))
            self.assertFalse((store.root / "example" / "example.json").exists())

    def test_first_layout_saves_with_its_image(self):
        empty = PanelStore(self.section.parent / "fresh")
        with self.assertRaises(FileNotFoundError):
            empty.read("environment", "layout.json")
        layout = json.dumps({"floorplan": {"file": "plan.png", "width": 4, "height": 3}, "items": []}).encode()
        version = empty.save_section("environment", {"plan.png": b"png", "layout.json": layout}, None)
        self.assertEqual(empty.read("environment", "layout.json")[:2], (layout, version))
        self.assertEqual(empty.read("environment", "plan.png")[0], b"png")
        with self.assertRaises(Conflict):
            empty.save_section("environment", {"layout.json": layout + b"\n"}, None)

    def test_repeating_a_save_succeeds_without_writing(self):
        _, version, _ = self.store.read("environment", "layout.json")
        document = self.initial + b"\n"
        saved = self.store.save("environment", "layout.json", document, version)
        before = self.layout.stat()
        # The client lost the first answer and sends the same save again.
        self.assertEqual(self.store.save("environment", "layout.json", document, version), saved)
        self.assertEqual((self.layout.stat().st_ino, self.layout.stat().st_mtime_ns), (before.st_ino, before.st_mtime_ns))

    def test_new_image_replaces_the_unreferenced_one(self):
        _, version, _ = self.store.read("environment", "layout.json")
        value = json.loads(self.initial)
        value["floorplan"]["file"] = "plan.png"
        self.store.save_section("environment", {"plan.png": b"png", "layout.json": json.dumps(value).encode()}, version)
        self.assertEqual(sorted(path.name for path in self.section.iterdir()), ["layout.json", "plan.png"])

    def test_section_save_rejects_unreferenced_layout_image(self):
        _, version, _ = self.store.read("environment", "layout.json")
        value = json.loads(self.initial)
        value["floorplan"]["file"] = "missing.png"
        with self.assertRaises(InvalidData):
            self.store.save_section("environment", {"layout.json": json.dumps(value).encode()}, version)
        self.assertEqual(self.layout.read_bytes(), self.initial)

    def test_section_export_holds_only_that_section(self):
        names = zipfile.ZipFile(io.BytesIO(self.store.export_package("environment"))).namelist()
        self.assertEqual(sorted(names), ["environment/floorplan.svg", "environment/layout.json", "secrets-required"])
        with self.assertRaises(FileNotFoundError):
            self.store.export_package("unknown")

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
        section, filename = entity_policy.SECTION, entity_policy.FILE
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
        section, filename = entity_policy.SECTION, entity_policy.FILE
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
        section, filename = registry_policy.SECTION, registry_policy.FILE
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
        section, filename = http_policy.SECTION, http_policy.FILE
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

    def test_legacy_mqtt_policy_requires_migration(self):
        section, filename = entity_policy.SECTION, entity_policy.FILE
        _, version, _ = self.store.read(section, filename)
        rule = {"ref": {"entityId": "sensor.example"}, "mqtt": {"enabled": True}}
        with self.assertRaisesRegex(InvalidData, "Legacy MQTT rules must be migrated"):
            self.store.save(section, filename, json.dumps([rule]).encode(), version)
        self.assertEqual(self.store.read(section, filename)[1], version)

    def test_shared_layout_contract(self):
        for path in (SAMPLES / "valid").glob("*.json"):
            with self.subTest(path=path.name):
                environment.validate_layout(path.read_bytes())
        for path in (SAMPLES / "invalid").glob("*.json"):
            with self.subTest(path=path.name), self.assertRaises(InvalidData):
                environment.validate_layout(path.read_bytes())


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
        self.assertEqual(report["environment"].state, "applied")
        self.assertEqual(self.store.read("environment", "layout.json")[0], self.layout)

    def test_unchanged_package_keeps_live_edit(self):
        self.store.apply_desired(self.desired.parent)
        _, current, _ = self.store.read("environment", "layout.json")
        edited = json.loads(self.layout)
        edited["items"][0]["x"] = 0.5
        self.store.save("environment", "layout.json", json.dumps(edited).encode(), current)
        report = self.store.apply_desired(self.desired.parent)
        self.assertEqual(report["environment"].state, "unchanged")
        self.assertEqual(json.loads(self.store.read("environment", "layout.json")[0])["items"][0]["x"], 0.5)

    def test_changed_package_overrides_live_edit(self):
        self.store.apply_desired(self.desired.parent)
        changed = json.loads(self.layout)
        changed["items"][0]["x"] = 0.25
        (self.desired / "layout.json").write_bytes(json.dumps(changed).encode())
        self.assertEqual(self.store.apply_desired(self.desired.parent)["environment"].state, "applied")
        self.assertEqual(json.loads(self.store.read("environment", "layout.json")[0])["items"][0]["x"], 0.25)

    def test_conflict_survives_export_and_restart_until_resolved(self):
        self.store.apply_desired(self.desired.parent)
        edited = json.loads(self.layout)
        edited["items"][0]["x"] = 0.5
        self.store.save("environment", "layout.json", json.dumps(edited).encode(),
                        self.store.current_revision("environment", "layout.json"))
        self.assertEqual(self.store.statuses()["environment"]["status"], "modified")
        (self.desired / "layout.json").write_bytes(self.layout + b"\n")
        self.store.apply_desired(self.desired.parent)
        restarted = PanelStore(self.store.root)
        status = restarted.statuses()["environment"]
        self.assertEqual(status["status"], "conflict")
        version, = status["conflicts"]
        with zipfile.ZipFile(io.BytesIO(restarted.export_conflict("environment", version))) as archive:
            self.assertEqual(json.loads(archive.read("environment/layout.json")), edited)
        restarted.export_package()
        self.assertEqual(restarted.statuses()["environment"]["status"], "conflict")
        restarted.resolve_conflict("environment", version)
        restarted.resolve_conflict("environment", version)
        self.assertEqual(restarted.statuses()["environment"]["status"], "consistent")

    def test_external_section_uses_native_file_only(self):
        base = self.store.root.parent
        native = base / "example.yaml"
        native.write_bytes(b"old")
        definition = store_module.Section("example.yaml", lambda _: None, external_path=native)
        store = PanelStore(self.store.root, {"example": definition})
        source = self.desired.parent / "example"
        source.mkdir()
        (source / "example.yaml").write_bytes(b"new")
        store.apply_desired(self.desired.parent)
        self.assertEqual(native.read_bytes(), b"new")
        self.assertFalse((store.root / "example").exists())
        native.write_bytes(b"edited")
        with zipfile.ZipFile(io.BytesIO(store.export_package("example"))) as archive:
            self.assertEqual(archive.read("example/example.yaml"), b"edited")

    def test_native_reload_and_concurrent_editor_preserve_local_changes(self):
        native = self.store.root.parent / "example.yaml"
        definition = store_module.Section("example.yaml", lambda _: None, external_path=native)
        store = PanelStore(self.store.root, {"example": definition})
        source = self.desired.parent / "example"
        source.mkdir()
        document = source / "example.yaml"
        document.write_bytes(b"first")
        store.apply_desired(self.desired.parent)
        native.write_bytes(b"edited while reload runs")
        store.complete("example", store.pending("example"))
        self.assertEqual(store.statuses()["example"]["status"], "modified")
        document.write_bytes(b"second")
        store.apply_desired(self.desired.parent)
        write_native = store.write_native
        def concurrent_edit(section, content, expected):
            native.write_bytes(b"edited before replacement")
            write_native(section, content, expected)
        document.write_bytes(b"third")
        with patch.object(store, "write_native", side_effect=concurrent_edit):
            store.apply_desired(self.desired.parent)
        preserved = []
        for version in store.conflict_versions("example"):
            with zipfile.ZipFile(io.BytesIO(store.export_conflict("example", version))) as archive:
                preserved.append(archive.read("example/example.yaml"))
        self.assertCountEqual(preserved, [b"edited while reload runs", b"edited before replacement"])
        self.assertEqual(native.read_bytes(), b"third")

    def test_pending_projection_exports_authored_intent_and_isolates_status_errors(self):
        live = b"old"
        definition = store_module.Section("example.json", lambda _: None, default=b"{}",
                                          project_actual=lambda _: live)
        invalid = store_module.Section("example.json", lambda _: None, default=b"{}",
                                      project_actual=lambda _: (_ for _ in ()).throw(InvalidData("unreadable")))
        store = PanelStore(self.store.root, {"example": definition, "invalid": invalid})
        source = self.desired.parent / "example"
        source.mkdir()
        (source / "example.json").write_bytes(b"new")
        store.apply_desired(self.desired.parent)
        with zipfile.ZipFile(io.BytesIO(store.export_package("example"))) as archive:
            self.assertEqual(archive.read("example/example.json"), b"new")
        self.assertIn("error", store.statuses()["invalid"])
        with zipfile.ZipFile(io.BytesIO(store.export_package())) as archive:
            self.assertEqual(archive.read("example/example.json"), b"new")
            self.assertEqual(json.loads(archive.read("export-errors.json")), {"invalid": "unreadable"})
        live = b"new"
        store.complete("example", store.pending("example"))
        live = b"native edit"
        with zipfile.ZipFile(io.BytesIO(store.export_package("example"))) as archive:
            self.assertEqual(archive.read("example/example.json"), b"native edit")

    def test_invalid_section_fails_alone_and_retries(self):
        (self.desired / "layout.json").write_bytes(b"{}")
        policy = self.desired.parent / "entity-manager"
        policy.mkdir()
        policy_file = entity_policy.FILE
        (policy / policy_file).write_bytes(entity_policy.EMPTY)
        report = self.store.apply_desired(self.desired.parent)
        self.assertTrue(report["environment"].failed)
        self.assertEqual(report["entity-manager"].state, "applied")
        self.assertTrue(self.store.apply_desired(self.desired.parent)["environment"].failed)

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
        self.assertEqual(fresh.apply_desired(target)["environment"].state, "applied")
        self.assertEqual(fresh.read("environment", "layout.json")[0], self.layout)
        self.assertEqual(fresh.read("environment", "floorplan.svg")[0], b"<svg/>")

    def test_invalid_document_writes_no_asset(self):
        (self.desired / "layout.json").write_bytes(b"{}")
        self.store.apply_desired(self.desired.parent)
        self.assertIsNone(self.store.current_revision("environment", "floorplan.svg"))

    def test_record_in_an_older_format_is_refused_and_kept(self):
        self.store.apply_desired(self.desired.parent)
        record = self.store.root / store_module.APPLIED_FILE
        record.write_text('{"environment": "0123"}')
        report = self.store.apply_desired(self.desired.parent)
        self.assertIn("unsupported format", report["environment"].error)
        self.assertEqual(record.read_text(), '{"environment": "0123"}')
        self.assertIn("unsupported format", self.store.statuses()["environment"]["error"])

    def test_corrupt_applied_record_reapplies(self):
        self.store.apply_desired(self.desired.parent)
        (self.store.root / store_module.APPLIED_FILE).write_text("{")
        self.assertIn("record could not be read", self.store.statuses()["environment"]["error"])
        report = self.store.apply_desired(self.desired.parent)
        self.assertTrue(report[store_module.APPLIED_FILE].failed)
        self.assertEqual(report["environment"].state, "applied")

    def test_unreadable_file_fails_section_only(self):
        unreadable = self.desired / "floorplan.svg"
        unreadable.chmod(0)
        self.addCleanup(unreadable.chmod, 0o644)
        report = self.store.apply_desired(self.desired.parent)
        self.assertTrue(report["environment"].error.startswith("PermissionError"))
