"""Exercise registry reconciliation with invented HA registries."""

import importlib.util
import json
from pathlib import Path
import sys
from types import ModuleType, SimpleNamespace
import unittest
from unittest.mock import Mock, patch

ROOT = Path(__file__).resolve().parents[2] / "integration/ha_panel"


def module(name, **fields):
    result = ModuleType(name)
    result.__dict__.update(fields)
    return result


class Named:
    """An area or label registry that derives IDs from the creating name, as HA does."""

    def __init__(self, id_field):
        self.id_field, self.entries = id_field, {}

    def get(self, key):
        return self.entries.get(key)

    def async_create(self, name):
        entry = SimpleNamespace(**{self.id_field: name.lower().replace(" ", "_")}, name=name, icon=None)
        self.entries[name] = entry
        return entry

    def async_update(self, key, **fields):
        self.entries[key].__dict__.update(fields)


class Devices:
    def __init__(self):
        self.entries, self.updates = {}, []

    def async_get_devices(self, identifiers=None, connections=None):
        found = self.entries.get(next(iter(identifiers or connections)), [])
        return found if isinstance(found, list) else [found]

    def async_update_device(self, device_id, **fields):
        self.updates.append((device_id, fields))
        next(e for e in self.entries.values() if e.id == device_id).__dict__.update(fields)


ISSUES = Mock()


def load(areas, labels, devices):
    areas.async_get_area, labels.async_get_label = areas.get, labels.get
    helpers = module(
        "homeassistant.helpers",
        area_registry=module("a", EVENT_AREA_REGISTRY_UPDATED="area", async_get=lambda hass: areas),
        label_registry=module("l", EVENT_LABEL_REGISTRY_UPDATED="label", async_get=lambda hass: labels),
        device_registry=module("d", EVENT_DEVICE_REGISTRY_UPDATED="device", async_get=lambda hass: devices),
        issue_registry=ISSUES,
    )
    modules = {
        "test_ha_panel": module("test_ha_panel", __path__=[str(ROOT)]),
        "homeassistant": module("homeassistant"),
        "homeassistant.const": module("c", EVENT_HOMEASSISTANT_STARTED="started"),
        "homeassistant.exceptions": module("e", HomeAssistantError=RuntimeError),
        "homeassistant.helpers": helpers,
    }
    spec = importlib.util.spec_from_file_location("test_ha_panel.registry_policy", ROOT / "registry_policy.py")
    result = importlib.util.module_from_spec(spec)
    with patch.dict(sys.modules, modules):
        spec.loader.exec_module(result)
    return result.RegistryPolicy


class Hass:
    bus = SimpleNamespace(async_listen=Mock())

    async def async_add_executor_job(self, job, *args):
        return job(*args)


DOCUMENT = {
    "areas": {"area_a": {"name": "Area A", "icon": "mdi:sofa"}},
    "labels": {"label_a": {"name": "Label A"}},
    "devices": [{"ref": {"connection": ["mac", "00:00:00:00:00:01"]}, "name": "Example Plug", "area_id": "area_a"}],
}


class RegistryPolicyTest(unittest.IsolatedAsyncioTestCase):
    async def test_creates_names_places_and_waits_for_late_devices(self):
        areas, labels, devices = Named("id"), Named("label_id"), Devices()
        store = SimpleNamespace(read=lambda *args: (json.dumps(DOCUMENT).encode(), "", ""))
        logger = Mock()
        policy = load(areas, labels, devices)(Hass(), store, logger)
        await policy.reconcile()
        self.assertEqual((areas.get("area_a").name, areas.get("area_a").icon), ("Area A", "mdi:sofa"))
        self.assertEqual(labels.get("label_a").name, "Label A")
        self.assertEqual(policy.status["missing"], [DOCUMENT["devices"][0]["ref"]])
        logger.warning.assert_not_called()
        ISSUES.async_delete_issue.assert_called_with(policy.hass, "ha_panel", "unapplied_registry")

        devices.entries[("mac", "00:00:00:00:00:01")] = SimpleNamespace(id="device-1", name_by_user=None, area_id=None)
        await policy.reconcile()
        self.assertEqual(devices.updates, [("device-1", {"name_by_user": "Example Plug", "area_id": "area_a"})])
        self.assertEqual(policy.status, {"failures": [], "missing": []})
        ISSUES.async_delete_issue.assert_called_with(policy.hass, "ha_panel", "unapplied_registry")
        await policy.reconcile()
        self.assertEqual(len(devices.updates), 1)

        plug = devices.entries[("mac", "00:00:00:00:00:01")]
        devices.entries[("mac", "00:00:00:00:00:01")] = [plug, SimpleNamespace(id="device-2")]
        await policy.reconcile()
        self.assertEqual(policy.status["failures"], [{"device": DOCUMENT["devices"][0]["ref"], "error": "Matches 2 devices"}])
