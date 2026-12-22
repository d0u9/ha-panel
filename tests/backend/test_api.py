"""Verify the save precondition read from request headers."""

import importlib.util
from pathlib import Path
import sys
from types import ModuleType, SimpleNamespace
import unittest
from unittest.mock import MagicMock, patch


def load_api():
    package = ModuleType("ha_panel_api_test")
    package.__path__ = []
    modules = {
        "aiohttp": SimpleNamespace(web=MagicMock()),
        "homeassistant": SimpleNamespace(),
        "homeassistant.components": SimpleNamespace(websocket_api=MagicMock()),
        "homeassistant.components.http": SimpleNamespace(HomeAssistantView=object),
        "homeassistant.core": SimpleNamespace(callback=lambda function: function),
        "voluptuous": MagicMock(),
        "ha_panel_api_test": package,
        "ha_panel_api_test.store": SimpleNamespace(Conflict=Exception, InvalidData=Exception),
        "ha_panel_api_test.ha.issues": SimpleNamespace(report_conflicts=MagicMock()),
    }
    path = Path(__file__).resolve().parents[2] / "integration/ha_panel/api.py"
    spec = importlib.util.spec_from_file_location("ha_panel_api_test.api", path)
    api = importlib.util.module_from_spec(spec)
    with patch.dict(sys.modules, modules):
        spec.loader.exec_module(api)
    return api


class ExpectedRevisionTest(unittest.TestCase):
    def test_weak_etag_from_a_proxy_names_the_same_revision(self):
        api = load_api()
        request = SimpleNamespace(headers={"If-Match": 'W/"abc"'})
        self.assertEqual(api.expected_revision(request), '"abc"')

    def test_encoding_suffix_from_a_proxy_names_the_same_revision(self):
        api = load_api()
        request = SimpleNamespace(headers={"If-Match": '"abc-zstd"'})
        self.assertEqual(api.expected_revision(request), '"abc"')

    def test_strong_etag_is_kept(self):
        api = load_api()
        request = SimpleNamespace(headers={"If-Match": '"abc"'})
        self.assertEqual(api.expected_revision(request), '"abc"')
