"""Exercise HTTP proxy reconciliation against an invented HA HTTP configuration store."""

import importlib.util
import json
from pathlib import Path
import sys
from types import ModuleType, SimpleNamespace
import unittest
from unittest.mock import AsyncMock, Mock, patch

ROOT = Path(__file__).resolve().parents[2] / "integration/ha_panel"
WANTED = {"use_x_forwarded_for": True, "trusted_proxies": ["10.0.0.0/24"]}
BASE = {"server_port": 8123, "use_x_forwarded_for": False, "created_at": "t", "error": None, "error_message": None}


def module(name, **fields):
    result = ModuleType(name)
    result.__dict__.update(fields)
    return result


class HttpStore:
    def __init__(self, stable, pending=None, active="stable"):
        self.stable, self.pending, self.active_config_type, self.default = stable, pending, active, BASE

    async def async_set_pending(self, config):
        self.pending = config

    async def async_promote_pending(self):
        self.stable, self.pending, self.active_config_type = self.pending, None, "stable"


def load(http_store, issues):
    modules = {
        "test_ha_panel": module("test_ha_panel", __path__=[str(ROOT)]),
        "homeassistant": module("homeassistant"),
        "homeassistant.components": module("homeassistant.components"),
        "homeassistant.components.http": module("homeassistant.components.http"),
        "homeassistant.components.http.config": module("h", async_get_and_load_store=AsyncMock(return_value=http_store)),
        "homeassistant.const": module("c", EVENT_HOMEASSISTANT_STARTED="started"),
        "homeassistant.exceptions": module("e", HomeAssistantError=RuntimeError),
        "homeassistant.helpers": module("homeassistant.helpers", issue_registry=issues),
    }
    spec = importlib.util.spec_from_file_location("test_ha_panel.http_policy", ROOT / "http_policy.py")
    result = importlib.util.module_from_spec(spec)
    with patch.dict(sys.modules, modules):
        spec.loader.exec_module(result)
    return result.HttpPolicy


class Hass:
    def __init__(self):
        self.bus = SimpleNamespace(async_listen=Mock())
        self.services = SimpleNamespace(async_call=AsyncMock())

    async def async_add_executor_job(self, job, *args):
        return job(*args)


def policy_for(http_store, document, issues):
    store = SimpleNamespace(read=lambda *args: (json.dumps(document).encode(), "", ""))
    hass = Hass()
    return load(http_store, issues)(hass, store, Mock()), hass


class HttpPolicyTest(unittest.IsolatedAsyncioTestCase):
    async def test_sets_pending_restarts_then_promotes_once_running(self):
        http_store, issues = HttpStore(dict(BASE)), Mock()
        policy, hass = policy_for(http_store, WANTED, issues)
        await policy.reconcile()
        self.assertEqual(http_store.pending, {"server_port": 8123, **WANTED})
        hass.services.async_call.assert_awaited_once_with("homeassistant", "restart")

        http_store.active_config_type = "pending"
        await policy.reconcile()
        self.assertEqual(http_store.stable["trusted_proxies"], WANTED["trusted_proxies"])
        await policy.reconcile()
        hass.services.async_call.assert_awaited_once()
        issues.async_delete_issue.assert_called_with(hass, "ha_panel", "unapplied_http")

    async def test_failed_trial_is_reported_without_a_restart_loop(self):
        failed = {**BASE, **WANTED, "error": "bind", "error_message": "Cannot bind."}
        issues = Mock()
        policy, hass = policy_for(HttpStore(dict(BASE), failed), WANTED, issues)
        await policy.reconcile()
        hass.services.async_call.assert_not_awaited()
        self.assertEqual(issues.async_create_issue.call_args.args[2], "unapplied_http")

    async def test_empty_document_leaves_http_alone(self):
        http_store = HttpStore(dict(BASE))
        policy, hass = policy_for(http_store, {}, Mock())
        await policy.reconcile()
        self.assertIsNone(http_store.pending)
        hass.services.async_call.assert_not_awaited()
