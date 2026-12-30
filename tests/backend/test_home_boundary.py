"""Run the executor against an invented home, with no Home Assistant module present at all."""

import importlib
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
from types import ModuleType, SimpleNamespace
import unittest
from unittest.mock import Mock, patch

ROOT = Path(__file__).resolve().parents[2] / "integration/ha_panel"
DOCUMENTS = {
    "areas": {"area_a": {"name": "Area A"}}, "labels": {"label_a": {"name": "Label A"}},
    "devices": {"example-plug": {"ref": {"identifier": ["example", "plug"]}, "area_id": "area_a"}},
}


class BoundaryTest(unittest.IsolatedAsyncioTestCase):
    async def test_the_executor_needs_only_the_boundary(self):
        package = ModuleType("boundary_ha_panel")
        package.__path__ = [str(ROOT)]
        with patch.dict(sys.modules, {"boundary_ha_panel": package, "homeassistant": None}):
            policy, devices, items, run, store_module, wanted = (importlib.import_module(f"boundary_ha_panel.{name}") for name in ("registry_policy", "devices", "items", "run", "store", "wanted"))
        asked, reports = [], []
        outcomes = {wanted.Area: wanted.Outcome(wanted.APPLIED), wanted.Label: wanted.Outcome(wanted.REFUSED, "Refused."),
                    wanted.Device: wanted.Outcome(wanted.REFUSED, "Refused.")}

        async def ensure(item):
            asked.append(item)
            return outcomes[type(item)]

        async def look(item):
            return None

        home = SimpleNamespace(ensure=ensure, look=look, report=lambda *report, **_: reports.append(report), watch=lambda *watch: Mock(), when_saved=Mock())
        with TemporaryDirectory() as folder:
            store = store_module.PanelStore(Path(folder).resolve() / "data", policy.DEFINITIONS | {devices.SECTION: devices.DEFINITION})
            pending = []
            for section, document in DOCUMENTS.items():
                store.save(section, f"{section}.json", json.dumps(document).encode(), store.current_revision(section, f"{section}.json"))
                pending += items.outstanding(store, section, None)
            await run.run(pending, home, store, None, {"retry_seconds": 60, "save_seconds": 30, "paused": False}, Mock()).attempt()
        ref = {"identifier": ["example", "plug"]}
        self.assertEqual(asked, [wanted.Area("area_a", "Area A", fields=frozenset({"name"})), wanted.Label("label_a", "Label A", fields=frozenset({"name"})), wanted.Device(ref, {"area_id": "area_a"})])
        self.assertEqual([(section, failure["item"]) for section, failures, *_ in reports for failure in failures], [("labels", "label label_a"), ("devices", "device plug")])


if __name__ == "__main__":
    unittest.main()
