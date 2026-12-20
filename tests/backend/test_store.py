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
InvalidLayout = store_module.InvalidLayout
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
        with self.assertRaises(InvalidLayout):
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
        with self.assertRaises(InvalidLayout):
            self.store.save("environment", "layout.json", json.dumps(value).encode(), version)
        self.assertEqual(self.layout.read_bytes(), self.initial)

    def test_shared_layout_contract(self):
        for path in (SAMPLES / "valid").glob("*.json"):
            with self.subTest(path=path.name):
                store_module.validate_layout(path.read_bytes())
        for path in (SAMPLES / "invalid").glob("*.json"):
            with self.subTest(path=path.name), self.assertRaises(InvalidLayout):
                store_module.validate_layout(path.read_bytes())


if __name__ == "__main__":
    unittest.main()
