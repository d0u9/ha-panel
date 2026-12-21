"""Verify the untested Home Assistant version warning."""

import importlib.util
from pathlib import Path
import sys
from types import SimpleNamespace
import unittest
from unittest.mock import MagicMock, patch


def load_compat(version):
    issues = MagicMock()
    modules = {
        "homeassistant": SimpleNamespace(),
        "homeassistant.const": SimpleNamespace(__version__=version),
        "homeassistant.helpers": SimpleNamespace(issue_registry=issues),
    }
    path = Path(__file__).resolve().parents[2] / "integration/ha_panel/compat.py"
    spec = importlib.util.spec_from_file_location("test_compat_module", path)
    compat = importlib.util.module_from_spec(spec)
    with patch.dict(sys.modules, modules):
        spec.loader.exec_module(compat)
    return compat, issues


class Hass:
    async def async_add_executor_job(self, job):
        return job()


class CompatTest(unittest.IsolatedAsyncioTestCase):
    async def test_tested_series_clears_the_warning(self):
        compat, issues = load_compat("2026.12.9")
        await compat.async_check_version(Hass(), "ha_panel")
        issues.async_delete_issue.assert_called_once()
        issues.async_create_issue.assert_not_called()

    async def test_untested_series_raises_the_warning(self):
        compat, issues = load_compat("2099.1.0b1")
        await compat.async_check_version(Hass(), "ha_panel")
        placeholders = issues.async_create_issue.call_args.kwargs["translation_placeholders"]
        self.assertEqual(placeholders["version"], "2099.1.0b1")


if __name__ == "__main__":
    unittest.main()
