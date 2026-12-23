"""Exercise reconciliation with an invented HA registry."""

import importlib
import json
from pathlib import Path
import sys
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, patch

from support import module

ROOT = Path(__file__).resolve().parents[2] / "integration/ha_panel"


ISSUES = Mock()


def load_policy(registry, available_areas):
    package = module("test_ha_panel", __path__=[str(ROOT)])
    entity_registry = module(
        "homeassistant.helpers.entity_registry",
        EVENT_ENTITY_REGISTRY_UPDATED="entity_registry_updated",
        async_get=lambda hass: registry,
        RegistryEntryDisabler=str,
        RegistryEntryHider=str,
    )
    area_registry = module(
        "homeassistant.helpers.area_registry",
        EVENT_AREA_REGISTRY_UPDATED="area_registry_updated",
        async_get=lambda hass: SimpleNamespace(async_get_area=lambda key: key if key in available_areas else None),
    )
    label_registry = module(
        "homeassistant.helpers.label_registry",
        EVENT_LABEL_REGISTRY_UPDATED="label_registry_updated",
        async_get_missing_label_ids=lambda hass, labels: set(),
    )
    modules = {
        "test_ha_panel": package,
        "homeassistant": module("homeassistant"),
        "homeassistant.const": module("homeassistant.const", EVENT_HOMEASSISTANT_STARTED="started"),
        "homeassistant.exceptions": module("homeassistant.exceptions", HomeAssistantError=RuntimeError),
        "homeassistant.helpers": module(
            "homeassistant.helpers", entity_registry=entity_registry,
            area_registry=area_registry, label_registry=label_registry, issue_registry=ISSUES,
            device_registry=module("d", EVENT_DEVICE_REGISTRY_UPDATED="device_registry_updated"),
        ),
        # The layer also knows accounts and connections and serves pages; nothing here uses that.
        "test_ha_panel.ha.accounts": Mock(KINDS={}),
        "test_ha_panel.ha.connections": Mock(KINDS={}),
        "test_ha_panel.ha.documents": Mock(KINDS={}),
        "test_ha_panel.ha.proxy": Mock(KINDS={}),
        "test_ha_panel.ha.release": Mock(KINDS={}),
        "test_ha_panel.ha.mqtt": Mock(KINDS={}),
        "test_ha_panel.ha.serve": Mock(),
    }
    with patch.dict(sys.modules, modules):
        home = importlib.import_module("test_ha_panel.ha.home")
        policy = importlib.import_module("test_ha_panel.entity_policy")
    return lambda hass, store: policy.EntityPolicy(home.Home(hass), store)


class Registry:
    def __init__(self):
        self.entry = None
        self.updates = []

    def async_get_entity_id(self, domain, platform, unique_id):
        if self.entry and (domain, platform, unique_id) == ("sensor", "example", "example-unique"):
            return self.entry.entity_id
        return None

    def async_get(self, entity_id):
        return self.entry if self.entry.entity_id == entity_id else None

    def async_update_entity(self, entity_id, **settings):
        self.updates.append((entity_id, settings))
        for field, value in settings.items():
            setattr(self.entry, "entity_id" if field == "new_entity_id" else field, value)
        return self.entry


class ReconciliationTest(unittest.IsolatedAsyncioTestCase):
    async def test_discovery_retries_independent_settings_and_renames_idempotently(self):
        registry = Registry()
        areas = set()
        ref = {"domain": "sensor", "platform": "example", "uniqueId": "example-unique"}
        rules = [{"ref": ref, "hidden": True, "settings": {
            "area_id": "example-area", "name": "Example renamed",
            "new_entity_id": "sensor.example_renamed", "disabled_by": None,
        }}]
        store = SimpleNamespace(read=lambda *args: (json.dumps(rules).encode(), "", "application/json"))

        hass = SimpleNamespace(bus=SimpleNamespace(async_listen=Mock()))
        policy = load_policy(registry, areas)(hass, store)
        policy.register()
        self.assertEqual(hass.bus.async_listen.call_count, 4)
        listener = Mock()
        stop = policy.subscribe(listener)

        await policy.reconcile()
        self.assertEqual(registry.updates, [])
        self.assertEqual(policy.status["missing"], [ref])
        ISSUES.async_delete_issue.assert_called_with(hass, "ha_panel", "unapplied_entity-manager")
        registry.entry = SimpleNamespace(
            entity_id="sensor.example_original", area_id=None, name=None, disabled_by="user"
        )
        await policy.reconcile()
        self.assertEqual(registry.entry.name, "Example renamed")
        self.assertEqual(registry.entry.entity_id, "sensor.example_renamed")
        self.assertIsNone(registry.entry.disabled_by)
        self.assertEqual(policy.status["failures"][0]["ref"], ref)
        self.assertIn("area_id", policy.status["failures"][0]["errors"])
        areas.add("example-area")
        await policy.reconcile()
        self.assertEqual(registry.entry.area_id, "example-area")
        self.assertEqual(policy.status, {"failures": [], "missing": []})
        ISSUES.async_delete_issue.assert_called_with(hass, "ha_panel", "unapplied_entity-manager")
        update_count = len(registry.updates)
        await policy.reconcile()
        self.assertEqual(len(registry.updates), update_count)
        store.read = lambda *_: (b"{}", None, None)
        await policy.reconcile()
        self.assertEqual(policy.status["error"], "Invalid entity policy.")
        self.assertIn("Invalid entity policy.", ISSUES.async_create_issue.call_args.kwargs["translation_placeholders"]["details"])
        stop()
        self.assertEqual(policy.listeners, set())
        self.assertTrue(rules[0]["hidden"])
