"""Run a reconciler against an invented home, with no Home Assistant module present at all."""

import importlib
import json
from pathlib import Path
import sys
from types import ModuleType, SimpleNamespace
import unittest
from unittest.mock import Mock, patch

ROOT = Path(__file__).resolve().parents[2] / "integration/ha_panel"
DOCUMENT = {
    "areas": {"area_a": {"name": "Area A"}}, "labels": {"label_a": {"name": "Label A"}},
    "devices": [{"ref": {"identifier": ["example", "plug"]}, "area_id": "area_a"}],
}


class BoundaryTest(unittest.IsolatedAsyncioTestCase):
    async def test_a_reconciler_needs_only_the_boundary(self):
        package = ModuleType("boundary_ha_panel")
        package.__path__ = [str(ROOT)]
        with patch.dict(sys.modules, {"boundary_ha_panel": package, "homeassistant": None}):
            policy = importlib.import_module("boundary_ha_panel.registry_policy")
            wanted = importlib.import_module("boundary_ha_panel.wanted")
        asked, reports = [], []
        outcomes = {wanted.Area: wanted.Outcome(wanted.APPLIED), wanted.Label: wanted.Outcome(wanted.FAILED, "Refused."),
                    wanted.Device: wanted.Outcome(wanted.WAITING)}

        async def ensure(item):
            asked.append(item)
            return outcomes[type(item)]

        home = SimpleNamespace(ensure=ensure, report=lambda *report: reports.append(report))
        store = SimpleNamespace(read=lambda *args: (json.dumps(DOCUMENT).encode(), "", ""))
        reconciler = policy.RegistryPolicy(home, store, Mock())
        await reconciler.reconcile()
        ref = {"identifier": ["example", "plug"]}
        self.assertEqual(asked, [wanted.Area("area_a", "Area A"), wanted.Label("label_a", "Label A"), wanted.Device(ref, {"area_id": "area_a"})])
        self.assertEqual(reports, [("registry", [{"label": "label_a", "error": "Refused."}])])
        self.assertEqual(reconciler.status["missing"], [ref])


if __name__ == "__main__":
    unittest.main()
