"""Exercise HTTP proxy reconciliation against an invented HA HTTP configuration store."""

import importlib
import json
from pathlib import Path
import sys
from types import SimpleNamespace
import unittest
from unittest.mock import AsyncMock, Mock, patch

from support import module

ROOT = Path(__file__).resolve().parents[2] / "integration/ha_panel"
WANTED = {"use_x_forwarded_for": True, "trusted_proxies": ["10.0.0.0/24"]}
BASE = {"server_port": 8123, "use_x_forwarded_for": False, "created_at": "t", "error": None, "error_message": None}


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
        # The layer also knows other kinds and serves pages; nothing here uses that.
        **{f"test_ha_panel.ha.{name}": Mock(KINDS={}) for name in ("accounts", "connections", "documents", "entities", "mqtt", "registries", "release", "serve")},
    }
    with patch.dict(sys.modules, modules):
        home = importlib.import_module("test_ha_panel.ha.home")
        policy = importlib.import_module("test_ha_panel.http_policy")
    return lambda hass, store, logger: policy.HttpPolicy(home.Home(hass), store, logger)


class Hass:
    def __init__(self):
        self.bus = SimpleNamespace(async_listen=Mock())
        self.services = SimpleNamespace(async_call=AsyncMock())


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
        policy.logger.info.assert_called_once()
        policy.logger.warning.assert_not_called()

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
        policy.register()
        self.assertEqual([call.args[0] for call in hass.bus.async_listen.call_args_list], ["started"])
        hass.services.async_call.assert_not_awaited()
