"""Verify the untested Home Assistant version warning."""

import importlib
from pathlib import Path
import sys
from types import ModuleType, SimpleNamespace
import unittest
from unittest.mock import MagicMock, patch


def load_compat(version):
    issues = MagicMock()
    modules = {
        "homeassistant": SimpleNamespace(),
        "homeassistant.const": SimpleNamespace(__version__=version),
        "homeassistant.helpers": SimpleNamespace(issue_registry=issues),
    }
    path = Path(__file__).resolve().parents[2] / "integration/ha_panel"
    package = ModuleType("release_ha_panel")
    package.__path__ = [str(path)]
    modules["release_ha_panel"] = package
    with patch.dict(sys.modules, modules):
        return importlib.import_module("release_ha_panel.ha.release"), issues


class Hass:
    async def async_add_executor_job(self, job):
        return job()


class CompatTest(unittest.IsolatedAsyncioTestCase):
    async def test_tested_series_clears_the_warning(self):
        release, issues = load_compat("2026.12.9")
        await release.check_release(Hass())
        issues.async_delete_issue.assert_called_once()
        issues.async_create_issue.assert_not_called()

    async def test_untested_series_raises_the_warning(self):
        release, issues = load_compat("2099.1.0b1")
        await release.check_release(Hass())
        placeholders = issues.async_create_issue.call_args.kwargs["translation_placeholders"]
        self.assertEqual(placeholders["version"], "2099.1.0b1")


if __name__ == "__main__":
    unittest.main()
