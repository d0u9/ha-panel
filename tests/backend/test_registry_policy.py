"""Exercise the registry section, from the contract to invented HA registries."""

import json
from pathlib import Path
from types import SimpleNamespace
import unittest
from unittest.mock import Mock

from support import ContractCase, load_panel, module

ROOT = Path(__file__).resolve().parents[2] / "integration/ha_panel"


class Named:
    """An area or label registry that derives IDs from the creating name, as HA does."""

    def __init__(self, id_field):
        self.id_field, self.entries, self.writes = id_field, {}, 0

    def get(self, key):
        return self.entries.get(key)

    def check(self, name, key=None):
        if any(entry.name == name for other, entry in self.entries.items() if other != key):
            raise ValueError(f"The name {name} is already in use")

    def async_create(self, name):
        self.check(name)
        self.writes += 1
        entry = SimpleNamespace(**{self.id_field: name.lower().replace(" ", "_")}, name=name, icon=None)
        self.entries[name] = entry
        return entry

    def async_update(self, key, **fields):
        self.check(fields.get("name"), key)
        self.writes += 1
        self.entries[key].__dict__.update(fields)

    def async_delete(self, key):
        self.writes += 1
        del self.entries[key]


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


def load(issues, areas, labels, devices):
    areas.async_get_area, labels.async_get_label = areas.get, labels.get
    helpers = module(
        "homeassistant.helpers",
        area_registry=module("a", EVENT_AREA_REGISTRY_UPDATED="area", async_get=lambda hass: areas),
        label_registry=module("l", EVENT_LABEL_REGISTRY_UPDATED="label", async_get=lambda hass: labels),
        device_registry=module("d", EVENT_DEVICE_REGISTRY_UPDATED="device", async_get=lambda hass: devices),
        issue_registry=issues,
    )
    # The layer also knows other kinds and serves pages; nothing here uses that.
    others = {f"test_ha_panel.ha.{name}": Mock(KINDS={}) for name in ("onboarding", "entities", "accounts", "connections", "documents", "proxy", "release", "mqtt", "serve")}
    panel = load_panel("registry_policy", others | {
        "test_ha_panel": module("test_ha_panel", __path__=[str(ROOT)]),
        "homeassistant": module("homeassistant"),
        "homeassistant.const": module("c", EVENT_HOMEASSISTANT_STARTED="started"),
        "homeassistant.exceptions": module("e", HomeAssistantError=RuntimeError),
        "homeassistant.helpers": helpers,
    })
    panel.accounts = others["test_ha_panel.ha.accounts"]
    return panel


MAC = ("mac", "00:00:00:00:00:01")
PLUG = {"ref": {"connection": list(MAC)}, "name": "Example Plug", "area_id": "area_a"}
DOCUMENT = {"areas": {"area_a": {"name": "Area A", "icon": "mdi:sofa"}}, "labels": {"label_a": {"name": "Label A"}}, "devices": [PLUG]}


def changed(**fields):
    return DOCUMENT | fields


class RegistryTest(ContractCase):
    section, document = "registry", "registry.json"

    def setUp(self):
        super().setUp()
        self.issues, self.areas, self.labels, self.devices = Mock(), Named("id"), Named("label_id"), Devices()
        self.hass = SimpleNamespace(is_stopping=False, state="running", bus=SimpleNamespace(async_listen=Mock()),
                                    config_entries=SimpleNamespace(async_entries=lambda: [SimpleNamespace(entry_id="entry-1")]))
        self.panel = load(self.issues, self.areas, self.labels, self.devices)

    async def start(self, **options):
        self.areas.writes = self.labels.writes = 0
        self.devices.updates.clear()
        await super().start(**options)

    def writes(self):
        return self.areas.writes, self.labels.writes, self.devices.updates

    def plug(self):
        return self.devices.entries.setdefault(MAC, SimpleNamespace(id="device-1", name_by_user=None, area_id=None))

    async def installed(self):
        self.plug()
        self.declare(DOCUMENT)
        await self.start()

    async def test_a_panel_save_while_paused_is_kept_and_waits(self):
        await self.installed()
        await self.start(paused=True)
        self.store.save("registry", "registry.json", json.dumps(changed(labels={"label_a": {"name": "Saved"}})).encode(),
                        self.store.current_revision("registry", "registry.json"))
        await self.runner.saved("registry")
        self.assertEqual((self.writes(), self.labels.get("label_a").name, len(self.runner.pending)), ((0, 0, []), "Label A", 1))
        self.runner.resume()
        await self.runner.resuming
        self.assertEqual((self.labels.get("label_a").name, self.runner.pending), ("Saved", []))

    async def test_creates_and_names_and_waits_for_a_late_device(self):
        self.declare(DOCUMENT)
        await self.start()
        self.assertEqual((self.areas.get("area_a").name, self.areas.get("area_a").icon, self.labels.get("label_a").name), ("Area A", "mdi:sofa", "Label A"))
        # Waiting is no failure: nothing is reported, and it is looked for again.
        self.assertEqual((self.problems(), len(self.runner.pending)), ([], 1))
        self.assertIsNotNone(self.runner.retry_timer.task)
        self.logger.info.assert_called_once_with("Items wait for Home Assistant", extra={"section": "registry", "count": 1})
        self.plug()
        found = dict(call.args for call in self.hass.bus.async_listen.call_args_list)["device"]
        # A device found while Home Assistant starts gets its turn once it started.
        self.hass.state = "starting"
        await found(None)
        self.assertEqual(self.devices.updates, [])
        self.hass.state = "running"
        await found(None)
        self.assertEqual(self.devices.updates, [("device-1", {"name_by_user": "Example Plug", "area_id": "area_a"})])
        self.assertEqual(self.runner.pending, [])

    async def test_an_area_the_home_had_not_saved_when_it_was_killed_is_made_again(self):
        self.declare(changed(devices=[]))
        await self.start(saved=False)
        self.assertEqual((self.store.recorded_items("registry")[0], self.runner.pending), ({}, []))
        # Killed: the next start has a home without the area and no memory of the last one.
        self.runner = None
        del self.areas.entries["area_a"]
        await self.start()
        self.assertEqual(self.areas.get("area_a").name, "Area A")
        # Saved this time, so a deletion in Home Assistant stays.
        del self.areas.entries["area_a"]
        await self.start()
        self.assertIsNone(self.areas.get("area_a"))

    async def test_names_change_places(self):
        names = lambda *order: {"areas": {f"area_{key}": {"name": name} for key, name in zip("abc", order)},
                                "labels": {f"label_{key}": {"name": name} for key, name in zip("abc", order)}, "devices": []}
        self.declare(names("One", "Two", "Three"))
        await self.start()
        # Two change places, then three in a circle, then one moves on to a name that another gives up.
        for order in (("Two", "One", "Three"), ("Three", "Two", "One"), ("One", "Three", "Two"), ("Two", "Three", "Four"), ("Three", "Four", "Two"), ("Two", "Three", "Four"), ("Three", "Four", "Five")):
            with self.subTest(order=order):
                self.declare(names(*order))
                await self.start()
                await self.runner.attempt()
                for registry in (self.areas, self.labels):
                    self.assertEqual(tuple(entry.name for entry in registry.entries.values()), order)
                self.assertEqual((self.problems(), self.runner.pending), ([], []))
        # A new area takes the name of one that is removed.
        document = names("Three", "Four", "Five")
        for entries in (document["areas"], document["labels"]):
            entries["new"] = entries.pop(next(iter(entries)))
        self.declare(document)
        await self.start()
        self.assertEqual((self.areas.get("new").name, self.areas.get("area_a"), self.problems()), ("Three", None, []))

    async def test_a_name_an_undeclared_area_has_is_reported_and_moves_nothing(self):
        self.areas.async_create("mine").name = "Mine"
        self.declare(changed(devices=[]))
        await self.start()
        self.declare(changed(areas={"area_a": {"name": "Mine"}}, devices=[]))
        await self.start()
        self.assertEqual((self.areas.get("area_a").name, self.areas.get("mine").name), ("Area A", "Mine"))
        self.assertEqual([problem["item"] for problem in self.problems()], ["area/area_a"])

    async def test_a_removal_saved_right_after_the_area_was_made_is_not_lost(self):
        self.declare(changed(devices=[]))
        await self.start(saved=False)
        content = json.dumps(changed(areas={}, devices=[])).encode()
        self.store.save(self.section, self.document, content, self.store.current_revision(self.section, self.document))
        await self.runner.saved(self.section)
        self.assertIsNone(self.areas.get("area_a"))

    async def test_what_was_applied_is_recorded_when_the_home_stops_or_after_a_while(self):
        self.declare(changed(devices=[]))
        await self.start(saved=False)
        self.panel.Home(self.hass).when_saved(30, self.runner.record_saved)
        await dict(call.args for call in self.hass.bus.async_listen.call_args_list)["close"](None)
        self.assertEqual(sorted(self.store.recorded_items("registry")[0]), ["area/area_a", "label/label_a"])

    async def test_nothing_is_created_before_onboarding_makes_its_own_areas(self):
        self.panel.accounts.onboarded.return_value = False
        self.declare(DOCUMENT)
        await self.start(owner="missing")
        self.assertEqual((self.writes(), self.problems(), len(self.runner.pending)), ((0, 0, []), [], 3))
        self.panel.accounts.onboarded.return_value = True
        await self.runner.attempt()
        self.assertEqual(set(self.areas.entries), {"area_a"})

    async def test_edits_made_in_home_assistant_survive_an_unchanged_contract(self):
        await self.installed()
        self.areas.get("area_a").name, self.labels.get("label_a").icon, self.plug().area_id = "Den", "mdi:tag", None
        await self.start()
        self.assertEqual(self.writes(), (0, 0, []))

    async def test_only_the_changed_field_is_applied(self):
        await self.installed()
        self.areas.get("area_a").name, self.plug().area_id = "Den", None
        self.declare(changed(areas={"area_a": {"name": "Area A", "icon": "mdi:bed"}}, devices=[PLUG | {"name": "Lamp"}]))
        await self.start()
        self.assertEqual((self.areas.get("area_a").name, self.areas.get("area_a").icon), ("Den", "mdi:bed"))
        self.assertEqual(self.devices.updates, [("device-1", {"name_by_user": "Lamp"})])
        self.assertEqual(self.preserved(), [])

    async def test_the_contract_wins_a_conflict_and_the_edit_is_preserved(self):
        await self.installed()
        self.areas.get("area_a").name = "Den"
        self.declare(changed(areas={"area_a": {"name": "Area One", "icon": "mdi:sofa"}}))
        await self.start()
        self.assertEqual(self.areas.get("area_a").name, "Area One")
        self.assertEqual([json.loads(document) for document in self.preserved()], [{"areas": {"area_a": {"name": "Den", "icon": "mdi:sofa"}}, "labels": {}, "devices": []}])

    async def test_a_value_cleared_in_home_assistant_is_an_edit_and_an_ambiguous_device_is_none(self):
        await self.installed()
        self.areas.get("area_a").icon = None
        self.devices.entries[MAC] = [self.plug(), SimpleNamespace(id="device-2")]
        self.declare(changed(areas={"area_a": {"name": "Area A", "icon": "mdi:bed"}}, devices=[PLUG | {"name": "Lamp"}]))
        await self.start()
        self.assertEqual([json.loads(document) for document in self.preserved()], [{"areas": {"area_a": {"name": "Area A"}}, "labels": {}, "devices": []}])

    async def test_a_new_home_keeps_no_copy_of_its_own_default_areas(self):
        self.areas.async_create("area_a").name = "Default"
        self.declare(DOCUMENT)
        await self.start(owner="missing")
        self.assertEqual((self.areas.get("area_a").name, self.preserved()), ("Area A", []))

    async def test_removals_delete_areas_and_labels_and_reset_devices(self):
        await self.installed()
        self.areas.async_create("area_b")
        self.declare({"areas": {}, "labels": {}, "devices": []})
        await self.start()
        self.assertEqual((set(self.areas.entries), self.labels.entries), ({"area_b"}, {}))
        self.assertEqual(self.devices.updates, [("device-1", {"name_by_user": None, "area_id": None})])
        self.assertEqual(self.runner.pending, [])

    async def test_devices_leave_an_area_before_it_is_deleted_and_a_missing_one_is_done(self):
        await self.installed()
        order = []
        self.areas.async_delete = lambda key: order.append(("area", list(self.devices.updates)))
        self.declare({"areas": {}, "labels": {}, "devices": []})
        await self.start()
        self.assertEqual(order, [("area", [("device-1", {"name_by_user": None, "area_id": None})])])
        self.declare(DOCUMENT)
        await self.start()
        self.devices.entries.clear()
        self.declare(changed(devices=[]))
        await self.start()
        self.assertEqual(self.runner.pending, [])

    async def test_a_value_home_assistant_never_had_is_no_edit(self):
        self.areas.async_create("area_a").name = "Area A"
        self.declare(DOCUMENT)
        await self.start()
        self.assertEqual((self.areas.get("area_a").icon, self.preserved()), ("mdi:sofa", []))

    async def test_a_removed_field_goes_back_to_the_default(self):
        await self.installed()
        self.declare(changed(areas={"area_a": {"name": "Area A"}}, devices=[{"ref": PLUG["ref"], "name": "Example Plug"}]))
        await self.start()
        self.assertIsNone(self.areas.get("area_a").icon)
        self.assertEqual(self.devices.updates, [("device-1", {"area_id": None})])

    async def test_an_ambiguous_device_or_missing_area_fails_alone(self):
        self.devices.entries[MAC] = [self.plug(), SimpleNamespace(id="device-2")]
        self.declare(DOCUMENT)
        await self.start()
        self.assertEqual([problem["error"] for problem in self.problems()], ["Matches 2 devices"])
        self.assertIsNotNone(self.areas.get("area_a"))

    async def test_child_devices_are_found_and_updated_through_their_own_registry_calls(self):
        self.devices.children[(("example", "child"), "entry-1")] = SimpleNamespace(id="child-1", name_by_user=None, area_id=None)
        self.declare(changed(devices=[{"ref": {"identifier": ["example", "child"]}, "name": "Example Lamp"}]))
        await self.start()
        self.assertEqual(self.devices.updates, [("child-1", {"name_by_user": "Example Lamp"})])

    async def test_an_export_has_what_the_home_has(self):
        await self.installed()
        self.areas.get("area_a").name, self.plug().name_by_user = "Den", None
        del self.labels.entries["label_a"]
        actual = json.loads((await self.runner.actual())["registry"])
        self.assertEqual(actual, {"areas": {"area_a": {"name": "Den", "icon": "mdi:sofa"}}, "labels": {}, "devices": [{"ref": PLUG["ref"], "area_id": "area_a"}]})
        self.panel.section.validate_registry(json.dumps(actual).encode())

    async def test_an_export_leaves_out_what_was_neither_declared_nor_set(self):
        self.plug()
        self.declare(changed(devices=[{"ref": PLUG["ref"], "name": "Example Plug"}]))
        await self.start()
        self.assertEqual(json.loads((await self.runner.actual())["registry"])["devices"], [{"ref": PLUG["ref"], "name": "Example Plug"}])
        self.plug().name_by_user = None
        self.assertEqual(json.loads((await self.runner.actual())["registry"])["devices"], [])

    async def test_a_document_survives_decoding_and_encoding(self):
        section = self.panel.section
        self.assertEqual(json.loads(section.encode(section.decode(json.dumps(DOCUMENT).encode()))), DOCUMENT)


if __name__ == "__main__":
    unittest.main()
