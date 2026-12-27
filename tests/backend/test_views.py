"""Keep the columns of the panel's tables in this installation only."""

import json
from pathlib import Path
import sys
import tempfile
from types import ModuleType
import unittest
import zipfile
from io import BytesIO

ROOT = Path(__file__).resolve().parents[2] / "integration/ha_panel"
package = ModuleType("ha_panel_views_test")
package.__path__ = [str(ROOT)]
sys.modules[package.__name__] = package

from ha_panel_views_test import http_policy, views  # noqa: E402
from ha_panel_views_test.store import InvalidData, PanelStore  # noqa: E402

COLUMNS = json.dumps({"columns": {"example-table": ["area", "labels"]}}).encode()


class ViewsTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name).resolve()
        self.store = PanelStore(self.root / "data", {module.SECTION: module.DEFINITION for module in (http_policy, views)})
        self.store.save("views", "table-views.json", COLUMNS, self.store.read("views", "table-views.json")[1])

    def test_it_is_kept_but_neither_exported_nor_compared_nor_replaced(self):
        self.assertEqual(self.store.read("views", "table-views.json")[0], COLUMNS)
        with zipfile.ZipFile(BytesIO(self.store.export_package())) as archive:
            self.assertEqual([name for name in archive.namelist() if "views" in name], [])
        with self.assertRaises(FileNotFoundError):
            self.store.export_package("views")
        self.assertEqual(set(self.store.statuses()), {"http"})
        (self.root / "desired/views").mkdir(parents=True)
        (self.root / "desired/views/table-views.json").write_bytes(views.EMPTY)
        self.assertEqual(self.store.apply_desired(self.root / "desired"), {})
        self.assertEqual(self.store.read("views", "table-views.json")[0], COLUMNS)

    def test_invalid_columns_are_refused(self):
        for document in ([], {}, {"columns": []}, {"columns": {"Example": []}}, {"columns": {"example": "area"}}, {"columns": {"example": [1]}}, {"columns": {}, "other": 1}):
            with self.subTest(document=document), self.assertRaises(InvalidData):
                views.validate_views(json.dumps(document))


if __name__ == "__main__":
    unittest.main()
