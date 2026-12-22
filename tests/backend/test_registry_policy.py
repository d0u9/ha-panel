"""Exercise registry reconciliation with invented HA registries."""

import importlib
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
        self.id_field, self.entries, self.writes = id_field, {}, 0

    def get(self, key):
        return self.entries.get(key)

    def async_create(self, name):
        self.writes += 1
        entry = SimpleNamespace(**{self.id_field: name.lower().replace(" ", "_")}, name=name, icon=None)
        self.entries[name] = entry
        return entry

    def async_update(self, key, **fields):
        self.writes += 1
        self.entries[key].__dict__.update(fields)


class Devices:
    def __init__(self):
        self.entries, self.children, self.updates = {}, {}, []

    def async_get_devices(self, identifiers=None, connections=None):
        found = self.entries.get(next(iter(identifiers or connections)), [])
        return found if isinstance(found, list) else [found]

    def async_update_device(self, device_id, **fields):
        self.updates.append((device_id, fields))
        next(e for e in self.entries.values() if e.id == device_id).__dict__.update(fields)

    def async_get_child_device_by_identifier(self, identifier, config_entry_id):
        return self.children.get((identifier, config_entry_id))

    def async_update_child_device(self, device_id, **fields):
        self.updates.append((device_id, fields))
        next(e for e in self.children.values() if e.id == device_id).__dict__.update(fields)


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
        # The layer also knows entities and accounts and connections and serves pages; nothing here uses that.
        "test_ha_panel.ha.entities": Mock(KINDS={}),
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
        policy = importlib.import_module("test_ha_panel.registry_policy")
    return lambda hass, store, logger: policy.RegistryPolicy(home.Home(hass), store, logger)


class Hass:
    def __init__(self):
        self.bus = SimpleNamespace(async_listen=Mock())
        self.config_entries = SimpleNamespace(async_entries=lambda: [SimpleNamespace(entry_id="entry-1")])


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
        ISSUES.async_delete_issue.assert_called_with(policy.home.hass, "ha_panel", "unapplied_registry")

        devices.entries[("mac", "00:00:00:00:00:01")] = SimpleNamespace(id="device-1", name_by_user=None, area_id=None)
        await policy.reconcile()
        self.assertEqual(devices.updates, [("device-1", {"name_by_user": "Example Plug", "area_id": "area_a"})])
        self.assertEqual(policy.status, {"failures": [], "missing": []})
        ISSUES.async_delete_issue.assert_called_with(policy.home.hass, "ha_panel", "unapplied_registry")
        writes = areas.writes, labels.writes
        await policy.reconcile()
        # Applying the same configuration again writes nothing.
        self.assertEqual((len(devices.updates), areas.writes, labels.writes), (1, *writes))

        plug = devices.entries[("mac", "00:00:00:00:00:01")]
        devices.entries[("mac", "00:00:00:00:00:01")] = [plug, SimpleNamespace(id="device-2")]
        await policy.reconcile()
        self.assertEqual(policy.status["failures"], [{"device": DOCUMENT["devices"][0]["ref"], "error": "Matches 2 devices"}])

    async def test_child_devices_are_found_and_updated_through_their_own_registry_calls(self):
        devices = Devices()
        devices.children[(("example", "child"), "entry-1")] = SimpleNamespace(id="child-1", name_by_user=None, area_id=None)
        document = {"areas": {}, "labels": {}, "devices": [{"ref": {"identifier": ["example", "child"]}, "name": "Example Lamp"}]}
        store = SimpleNamespace(read=lambda *args: (json.dumps(document).encode(), "", ""))
        policy = load(Named("id"), Named("label_id"), devices)(Hass(), store, Mock())
        await policy.reconcile()
        self.assertEqual(devices.updates, [("child-1", {"name_by_user": "Example Lamp"})])
        self.assertEqual(policy.status, {"failures": [], "missing": []})

    async def test_watches_start_and_every_kind_it_declares(self):
        policy = load(Named("id"), Named("label_id"), Devices())(Hass(), Mock(), Mock())
        policy.register()
        events = [call.args[0] for call in policy.home.hass.bus.async_listen.call_args_list]
        self.assertEqual(events, ["started", "area", "label", "device"])
