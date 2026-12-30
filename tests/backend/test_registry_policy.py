"""Exercise the registry section, from the contract to invented HA registries."""

import json
from pathlib import Path
import re
import threading
from types import SimpleNamespace
import unittest
from unittest.mock import AsyncMock, Mock, patch

from support import ContractCase, load_panel, module

ROOT = Path(__file__).resolve().parents[2] / "integration/ha_panel"


class Named:
    """An area or label registry that derives IDs from the creating name, as HA does."""

    def __init__(self, id_field):
        self.id_field, self.entries, self.writes = id_field, {}, 0

    def get(self, key):
        return self.entries.get(key)

    def by_name(self, name):
        """Names that differ only in case or spaces are the same to HA."""
        return next((entry for entry in self.entries.values() if entry.name.casefold().replace(" ", "") == name.casefold().replace(" ", "")), None)

    def check(self, name, key=None):
        found = name and self.by_name(name)
        if found and getattr(found, self.id_field) != key:
            raise ValueError(f"The name {name} is already in use")

    def async_create(self, name):
        self.check(name)
        self.writes += 1
        key = re.sub("_+", "_", name.lower().replace(" ", "_"))
        entry = self.entries[key] = SimpleNamespace(**{self.id_field: key}, name=name, icon=None, color=None)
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

    def with_label(self, label):
        return [entry for entry in (*self.entries.values(), *self.children.values()) if label in entry.labels]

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
    labels.async_list_labels = lambda: list(labels.entries.values())
    areas.async_get_area_by_name, labels.async_get_label_by_name = areas.by_name, labels.by_name
    helpers = module(
        "homeassistant.helpers",
        area_registry=module("a", EVENT_AREA_REGISTRY_UPDATED="area", async_get=lambda hass: areas),
        label_registry=module("l", EVENT_LABEL_REGISTRY_UPDATED="label", async_get=lambda hass: labels,
                              async_get_missing_label_ids=lambda hass, wanted: {label for label in wanted if labels.get(label) is None}),
        device_registry=module("d", EVENT_DEVICE_REGISTRY_UPDATED="device", async_get=lambda hass: devices,
                               async_entries_for_label=lambda registry, label: registry.with_label(label)),
        issue_registry=issues,
    )
    # The layer also knows other kinds and serves pages; nothing here uses that.
    others = {f"test_ha_panel.ha.{name}": Mock(KINDS={}) for name in ("onboarding", "entities", "accounts", "connections", "documents", "proxy", "release", "matter", "mqtt", "serve")}
    others["test_ha_panel.ha.entities"].of_device = others["test_ha_panel.ha.entities"].with_label = Mock(return_value=[])
    panel = load_panel("devices", others | {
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
# The documents of the three sections, by their names; devices as a list, since most tests have only the plug.
DOCUMENT = {"areas": {"area_a": {"name": "Area A", "icon": "mdi:sofa"}}, "labels": {"label_a": {"name": "Label A"}}, "devices": [PLUG]}


def changed(**fields):
    return DOCUMENT | fields


def named(devices):
    """The document of these devices: the plug has an identifier of its own, the others the one made up for them."""
    return {"example-plug" if device["ref"] == PLUG["ref"] else "/".join((kind, *pair)): device for device in devices for kind, pair in device["ref"].items()}


class RegistryTest(ContractCase):
    section, document = "devices", "devices.json"

    def definitions(self):
        return self.panel.registry_policy.DEFINITIONS | {"devices": self.panel.section.DEFINITION}

    def declare(self, document, secrets=None):
        for section, content in (document | {"devices": named(document["devices"])}).items():
            folder = self.contract / "desired" / section
            folder.mkdir(exist_ok=True)
            (folder / f"{section}.json").write_text(json.dumps(content))

    async def save(self, section, content):
        """Save one document in the panel."""
        self.store.save(section, f"{section}.json", json.dumps(content).encode(), self.store.current_revision(section, f"{section}.json"))
        await self.runner.saved(section)

    def problems(self):
        return [problem for section in self.runner.sections for problem in self.runner.reported.get(section, [])]

    def preserved(self):
        """Each kept copy as {section: document}."""
        found = []
        for section in self.runner.sections:
            for version in self.store.conflict_versions(section):
                _, _, files = self.store.kept(section, version)
                found.append({section: json.loads(files[f"{section}.json"])})
        return found

    def check(self, documents):
        """Whether a contract may have these documents."""
        for section, definition in self.definitions().items():
            content = documents[section]
            definition.validate(json.dumps(named(content) if section == "devices" else content).encode())

    async def exported(self, only=None):
        """The three documents, devices as a list."""
        actual = await self.runner.actual(only)
        documents = {section: json.loads(content) for section, content in actual.items()}
        return documents | ({"devices": list(documents["devices"].values())} if "devices" in documents else {})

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
        return self.devices.entries.setdefault(MAC, SimpleNamespace(id="device-1", name_by_user=None, area_id=None, labels=set(), identifiers=set(), connections={MAC}))

    async def installed(self):
        self.plug()
        self.declare(DOCUMENT)
        await self.start()

    async def test_a_panel_save_while_paused_is_kept_and_waits(self):
        await self.installed()
        await self.start(paused=True)
        await self.save("labels", {"label_a": {"name": "Saved"}})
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
        self.logger.info.assert_called_once_with("Items wait for Home Assistant", extra={"section": "devices", "count": 1})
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
        self.assertEqual((self.store.recorded_items("areas")[0], self.runner.pending), ({}, []))
        # Killed: the next start has a home without the area and no memory of the last one.
        self.runner = None
        del self.areas.entries["area_a"]
        await self.start()
        self.assertEqual(self.areas.get("area_a").name, "Area A")
        # Saved this time, so a deletion in Home Assistant stays.
        del self.areas.entries["area_a"]
        await self.start()
        self.assertIsNone(self.areas.get("area_a"))

    async def test_an_unreadable_record_is_never_read_in_the_event_loop(self):
        await self.installed()
        record = self.root / "data" / self.panel.store.RECORD_FILE
        record.write_text("{}")
        threads, load = [], self.panel.store.PanelStore.recorded
        with patch.object(self.panel.store.PanelStore, "recorded", lambda store: threads.append(threading.get_ident()) or load(store)):
            self.store.record, self.runner.checked = None, False
            await self.runner.attempt()
            await self.runner.saved("areas")
        self.assertTrue(threads)
        self.assertNotIn(threading.get_ident(), threads)
        self.assertEqual(record.read_text(), "{}")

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
        self.assertEqual([problem["item"] for problem in self.problems()], ["area area_a"])

    async def test_a_removal_saved_right_after_the_area_was_made_is_not_lost(self):
        self.declare(changed(devices=[]))
        await self.start(saved=False)
        await self.save("areas", {})
        self.assertIsNone(self.areas.get("area_a"))

    async def test_what_was_applied_is_recorded_when_the_home_stops_or_after_a_while(self):
        self.declare(changed(devices=[]))
        await self.start(saved=False)
        self.panel.Home(self.hass).when_saved(30, self.runner.record_saved)
        await dict(call.args for call in self.hass.bus.async_listen.call_args_list)["close"](None)
        self.assertEqual([sorted(self.store.recorded_items(section)[0]) for section in ("areas", "labels")], [["area_a"], ["label_a"]])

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
        self.assertEqual(self.preserved(), [{"areas": {"area_a": {"name": "Den", "icon": "mdi:sofa"}}}])

    async def test_a_value_cleared_in_home_assistant_is_an_edit_and_an_ambiguous_device_is_none(self):
        await self.installed()
        self.areas.get("area_a").icon = None
        self.devices.entries[MAC] = [self.plug(), SimpleNamespace(id="device-2")]
        self.declare(changed(areas={"area_a": {"name": "Area A", "icon": "mdi:bed"}}, devices=[PLUG | {"name": "Lamp"}]))
        await self.start()
        self.assertEqual(self.preserved(), [{"areas": {"area_a": {"name": "Area A"}}}])

    async def test_a_new_home_keeps_no_copy_of_its_own_default_areas(self):
        self.areas.async_create("area_a").name = "Default"
        self.declare(DOCUMENT)
        await self.start(owner="missing")
        self.assertEqual((self.areas.get("area_a").name, self.preserved()), ("Area A", []))

    async def test_a_new_home_keeps_no_copy_of_what_a_failed_attempt_left(self):
        self.areas.async_create("area_a").name = "Lounge"
        self.declare(changed(areas={"area_b": {"name": "Lounge"}, "area_a": {"name": "Den"}}, devices=[]))
        await self.start(owner="missing")
        await self.runner.attempt()
        self.assertEqual({key: area.name for key, area in self.areas.entries.items()}, {"area_a": "Den", "area_b": "Lounge"})
        self.assertEqual((self.runner.pending, self.preserved()), ([], []))

    async def test_a_failed_item_that_cannot_be_read_back_stops_no_other(self):
        self.plug()
        self.declare(changed(areas={}))
        await self.start(owner="missing")
        self.runner.pending = [item._replace(left=None) for item in self.runner.pending]
        with patch.object(self.runner.home, "look", AsyncMock(side_effect=ValueError("unreadable"))):
            await self.runner.attempt()
            self.assertIn("Area is missing.", self.problems()[0]["error"])
            await self.runner.attempt()
        self.assertNotIn("Area is missing.", self.problems()[0]["error"])
        self.areas.async_create("area_a")
        await self.runner.attempt()
        self.assertEqual((self.plug().name_by_user, self.runner.pending), ("Example Plug", []))

    async def test_areas_that_changed_names_are_created_under_their_ids(self):
        self.declare(changed(areas={"den": {"name": "Lounge"}, "lounge": {"name": "Den"}}, devices=[]))
        await self.start(owner="missing")
        self.assertEqual({key: area.name for key, area in self.areas.entries.items()}, {"den": "Lounge", "lounge": "Den"})
        self.assertEqual((self.runner.pending, self.problems()), ([], []))

    async def test_default_areas_of_a_new_home_change_names(self):
        self.areas.async_create("den").name, self.areas.async_create("lounge").name = "Den", "Lounge"
        self.declare(changed(areas={"den": {"name": "Lounge"}, "lounge": {"name": "Den"}}, devices=[]))
        await self.start(owner="missing")
        self.assertEqual({key: area.name for key, area in self.areas.entries.items()}, {"den": "Lounge", "lounge": "Den"})
        self.assertEqual((self.runner.pending, self.preserved()), ([], []))

    async def test_an_area_that_made_way_in_vain_gets_its_name_back(self):
        for name in ("Den", "Lounge", "Attic"):
            self.areas.async_create(name)
        # Attic is nobody's to rename, so den cannot leave its name to lounge.
        self.declare(changed(areas={"den": {"name": "Attic"}, "lounge": {"name": "Den"}}, devices=[]))
        await self.start()
        await self.runner.attempt()
        self.assertEqual({key: area.name for key, area in self.areas.entries.items()}, {"den": "Den", "lounge": "Lounge", "attic": "Attic"})
        self.assertEqual((len(self.runner.pending), self.areas.get("den").icon), (2, None))

    async def test_names_that_free_one_another_need_one_attempt(self):
        for area_id, name in (("one", "Den"), ("two", "Attic"), ("three", "Lounge")):
            self.areas.async_create(area_id).name = name
        # Each waits for the next, in the order they are tried.
        self.declare(changed(areas={"one": {"name": "Attic"}, "two": {"name": "Lounge"}, "three": {"name": "Porch"}}, devices=[]))
        await self.start(owner="missing")
        self.assertEqual({key: area.name for key, area in self.areas.entries.items()}, {"one": "Attic", "two": "Lounge", "three": "Porch"})
        self.assertEqual(self.runner.pending, [])

    async def test_a_taken_name_creates_nothing_and_leaves_the_other_area_alone(self):
        self.areas.async_create("area_a").name = "Lounge"
        self.declare(changed(areas={"lounge": {"name": "Lounge"}}, devices=[]))
        await self.start()
        self.assertEqual({key: area.name for key, area in self.areas.entries.items()}, {"area_a": "Lounge"})
        self.assertIn("already in use", self.problems()[0]["error"])

    async def test_an_id_home_assistant_would_not_derive_leaves_nothing_behind(self):
        self.declare(changed(areas={"area__a": {"name": "Den"}}, devices=[]))
        await self.start()
        self.assertEqual((self.areas.entries, len(self.problems())), ({}, 1))

    async def test_declaring_an_area_the_home_has_leaves_its_icon(self):
        self.areas.async_create("area_a").icon = "mdi:bed"
        self.declare(changed(areas={"area_a": {"name": "Den"}}, devices=[]))
        await self.start()
        self.assertEqual((self.areas.get("area_a").name, self.areas.get("area_a").icon), ("Den", "mdi:bed"))

    async def test_an_icon_set_in_home_assistant_is_preserved_when_its_label_is_removed(self):
        await self.installed()
        self.labels.get("label_a").icon = "mdi:tag"
        self.declare(changed(labels={}))
        await self.start()
        self.assertEqual((self.labels.entries, self.preserved()), ({}, [{"labels": {"label_a": {"name": "Label A", "icon": "mdi:tag"}}}]))

    async def test_the_color_of_a_label_is_applied_exported_and_kept_when_the_label_goes(self):
        labels = {"label_a": {"name": "Label A", "color": "orange"}}
        self.declare(changed(labels=labels, devices=[]))
        await self.start()
        self.assertEqual((self.labels.get("label_a").color, self.runner.pending), ("orange", []))
        self.labels.get("label_a").color = "#112233"
        self.assertEqual((await self.exported())["labels"], {"label_a": {"name": "Label A", "color": "#112233"}})
        self.declare(changed(labels={}, devices=[]))
        await self.start()
        self.assertEqual((self.labels.entries, self.preserved()), ({}, [{"labels": {"label_a": {"name": "Label A", "color": "#112233"}}}]))

    async def test_a_color_chosen_in_the_home_is_exported_though_undeclared(self):
        await self.installed()
        self.labels.get("label_a").color = "deep-purple"
        self.assertEqual((await self.exported())["labels"], {"label_a": {"name": "Label A", "color": "deep-purple"}})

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

    async def test_only_one_matching_device_has_entities_to_export(self):
        found = Mock(return_value=["entity"])
        self.plug()
        self.declare(DOCUMENT)
        await self.start()
        device = self.panel.wanted.Device(PLUG["ref"], {})
        with patch.object(self.panel.registries, "of_device", found):
            self.assertEqual(await self.runner.home.belongings(device), ["entity"])
            found.assert_called_once_with(self.hass, "device-1")
            self.devices.entries[MAC] = [self.devices.entries[MAC], SimpleNamespace(id="device-2")]
            self.assertEqual(await self.runner.home.belongings(device), [])

    async def test_child_devices_are_found_and_updated_through_their_own_registry_calls(self):
        self.devices.children[(("example", "child"), "entry-1")] = SimpleNamespace(id="child-1", name_by_user=None, area_id=None, labels=set())
        self.declare(changed(devices=[{"ref": {"identifier": ["example", "child"]}, "name": "Example Lamp"}]))
        await self.start()
        self.assertEqual(self.devices.updates, [("child-1", {"name_by_user": "Example Lamp"})])

    async def test_an_export_has_what_the_home_has(self):
        await self.installed()
        self.areas.get("area_a").name, self.plug().name_by_user = "Den", None
        del self.labels.entries["label_a"]
        actual = (await self.exported())
        self.assertEqual(actual, {"areas": {"area_a": {"name": "Den", "icon": "mdi:sofa"}}, "labels": {}, "devices": [{"ref": PLUG["ref"], "area_id": "area_a"}]})
        self.check(actual)

    async def test_an_export_has_an_area_made_in_the_home_that_a_declared_device_is_in(self):
        await self.installed()
        for area_id in ("added", "unused"):
            self.areas.async_create(area_id).name = area_id.title()
        self.plug().area_id = "added"
        exported = (await self.exported())
        self.assertEqual(exported["areas"], {"added": {"name": "Added"}} | DOCUMENT["areas"])
        self.assertEqual(exported["devices"], [PLUG | {"area_id": "added"}])
        # What the panel shows and saves has only what is declared.
        self.assertEqual((await self.exported("areas"))["areas"], DOCUMENT["areas"])

    async def test_labels_of_a_device_are_applied_kept_and_given_back(self):
        labels = {f"label_{key}": {"name": f"Label {key}"} for key in "ab"}
        self.plug().labels = {"label_a"}
        self.declare(changed(labels=labels, devices=[PLUG | {"labels": ["label_b", "label_a"]}]))
        await self.start()
        self.assertEqual((self.plug().labels, self.runner.pending), ({"label_a", "label_b"}, []))
        self.assertEqual((await self.exported())["devices"], [PLUG | {"labels": ["label_a", "label_b"]}])
        # An edit in Home Assistant stays, and is exported.
        self.plug().labels = set()
        await self.start()
        self.assertEqual((self.plug().labels, (await self.exported())["devices"]), (set(), [PLUG]))
        self.plug().labels = {"label_a"}
        self.declare(changed(labels=labels))
        await self.start()
        self.assertEqual(self.plug().labels, set())

    async def test_the_panel_takes_the_last_label_and_the_name_of_an_undeclared_device_away(self):
        await self.installed()
        phone = ("example", "phone")
        entry = self.devices.entries[phone] = SimpleNamespace(id="phone-1", name_by_user="Example Phone", area_id=None, labels={"label_a"}, identifiers={phone}, connections=set())
        cleared = {"ref": {"identifier": list(phone)}, "labels": [], "name": None}
        await self.save("devices", named([PLUG, cleared]))
        self.assertEqual((entry.labels, entry.name_by_user, self.runner.pending), (set(), None, []))
        self.assertEqual((await self.exported())["devices"], [PLUG])

    async def test_a_device_is_named_by_the_references_another_home_finds_it_by(self):
        phone = ("example", "phone")
        self.devices.entries[phone] = SimpleNamespace(id="phone-1", identifiers={phone}, connections=set())
        self.devices.entries["example", "entry-1"] = SimpleNamespace(id="service-1", identifiers={("example", "entry-1")}, connections=set())
        self.devices.async_get = lambda key: next((entry for entry in self.devices.entries.values() if entry.id == key), None)
        home = self.panel.Home(self.hass)
        self.assertEqual(await home.device_references(["phone-1", "service-1", "gone"]), {"phone-1": [{"identifier": list(phone)}], "service-1": []})

    async def test_a_label_added_in_the_home_stays_when_the_contract_changes_or_removes_the_device(self):
        labels = {f"label_{key}": {"name": f"Label {key}"} for key in "abc"}
        plug = lambda *names: PLUG | {"labels": [f"label_{key}" for key in names]}
        self.plug()
        self.declare(changed(labels=labels, devices=[plug("a")]))
        await self.start()
        self.plug().labels = {"label_a", "label_c"}
        for devices, expected in (([plug("b")], {"label_b", "label_c"}), ([plug("b") | {"name": "Lamp"}], {"label_b", "label_c"}),
                                  ([plug()], {"label_c"}), ([plug("a")], {"label_a", "label_c"}), ([PLUG], {"label_c"}), ([plug("b")], {"label_b", "label_c"}), ([], {"label_c"})):
            with self.subTest(devices=devices):
                self.declare(changed(labels=labels, devices=devices))
                await self.start()
                self.assertEqual((self.plug().labels, self.runner.pending, self.preserved()), (expected, [], []))
                await self.start(contract=False)
                self.assertEqual((self.plug().labels, len(self.devices.updates)), (expected, 0))
        self.assertIsNone(self.plug().name_by_user)

    async def test_a_label_taken_away_in_the_panel_goes_though_the_home_added_it(self):
        labels = {"label_a": {"name": "Label a"}, "label_b": {"name": "Label b"}}
        self.plug()
        self.declare(changed(labels=labels, devices=[PLUG | {"labels": ["label_a"]}]))
        await self.start()
        self.plug().labels = {"label_a", "label_b"}
        shown = json.loads((await self.runner.actual("devices"))["devices"])
        self.assertEqual(shown["example-plug"]["labels"], ["label_a", "label_b"])
        shown["example-plug"]["labels"] = ["label_a"]
        await self.save("devices", shown)
        self.assertEqual((self.plug().labels, self.runner.pending), ({"label_a"}, []))

    async def test_a_contract_brings_back_what_the_panel_deleted_and_keeps_no_copy_of_nothing(self):
        await self.installed()
        await self.save("labels", {})
        self.assertIsNone(self.labels.get("label_a"))
        self.declare(changed(labels={"label_a": {"name": "Label One"}}))
        await self.start()
        self.assertEqual((self.labels.get("label_a").name, self.preserved()), ("Label One", []))

    async def test_a_contract_over_an_unreadable_stored_document_removes_nothing_it_still_declares(self):
        await self.installed()
        self.declare(changed(areas={"area_a": {"name": "Den"}, "area_b": {"name": "Attic"}}))
        await self.start()
        self.store.path("areas", "areas.json").write_bytes(b"[]")
        self.declare(changed(areas={"area_a": {"name": "Lounge"}, "area_b": {"name": "Attic"}}))
        await self.start()
        self.assertEqual({key: area.name for key, area in self.areas.entries.items()}, {"area_a": "Lounge", "area_b": "Attic"})
        self.assertEqual((json.loads(self.store.read("areas", "areas.json")[0])["area_b"], self.preserved()), ({"name": "Attic"}, [{"areas": []}]))

    async def test_a_label_that_is_missing_sets_nothing_of_the_device(self):
        self.plug()
        self.declare(changed(devices=[PLUG | {"labels": ["label_b"]}]))
        await self.start()
        self.assertEqual(([problem["error"] for problem in self.problems()], self.devices.updates), (["Label is missing."], []))

    async def test_an_export_has_every_label_and_each_device_with_one(self):
        """Labelling a phone in Home Assistant is enough: nobody has to declare it or the label first."""
        await self.installed()
        self.labels.async_create("label_b").name = "Label B"
        self.labels.async_create("unused").color = "orange"
        phone = ("example", "example-phone")
        self.devices.entries[phone] = SimpleNamespace(id="phone-1", name_by_user="Example Phone", area_id="area_a", labels={"label_a", "label_b"},
                                                      identifiers={phone, ("example", "entry-1-phone")}, connections=set())
        self.devices.entries["example", "other"] = SimpleNamespace(id="other-1", name_by_user=None, area_id=None, labels={"label_b"}, identifiers={("example", "other")}, connections=set())
        # The plug is declared by its address, though it has an identifier too.
        self.devices.entries["example", "plug"] = plug = self.plug()
        plug.labels, plug.identifiers, plug.connections = {"label_a"}, {("example", "plug")}, {MAC}
        with patch.object(self.panel.registries, "of_device", Mock(return_value=[])) as entities:
            exported = (await self.exported())
            self.assertEqual({call.args[1] for call in entities.call_args_list}, {"device-1", "phone-1", "other-1"})
        self.assertEqual(exported["devices"], [PLUG | {"labels": ["label_a"]}, {"ref": {"identifier": list(phone)}, "labels": ["label_a", "label_b"]},
                                               {"ref": {"identifier": ["example", "other"]}, "labels": ["label_b"]}])
        self.assertEqual(exported["labels"], {"label_a": {"name": "Label A"}, "label_b": {"name": "Label B"}, "unused": {"name": "unused", "color": "orange"}})
        self.check(exported)
        # What the panel shows and saves has only what is declared.
        self.assertEqual(len((await self.exported("devices"))["devices"]), 1)

    async def test_an_export_leaves_out_a_label_that_waits_to_be_removed(self):
        await self.installed()
        self.declare(changed(labels={}))
        with patch.object(self.labels, "async_delete", side_effect=ValueError("busy")):
            await self.start()
        self.assertIsNotNone(self.labels.get("label_a"))
        # Nothing is left of the section, so the export has the stored document.
        self.assertEqual((await self.exported()).get("labels", {}), json.loads(self.store.read("labels", "labels.json")[0]))
        self.assertEqual(json.loads(self.store.read("labels", "labels.json")[0]), {})

    async def test_the_entities_with_a_label_belong_to_it(self):
        setting = self.panel.wanted.EntitySetting({"domain": "sensor", "platform": "example", "uniqueId": "one"}, "labels", ["label_a"])
        with patch.object(self.panel.registries, "with_label", Mock(return_value=[setting])) as found:
            self.assertEqual(await self.panel.Home(self.hass).belongings(self.panel.wanted.Label("label_a", "Label A")), [setting])
            found.assert_called_once_with(self.hass, "label_a")

    async def test_an_export_brings_the_edits_of_the_home_into_a_contract_that_changed_too(self):
        labels = {"label_a": {"name": "Label A"}, "label_b": {"name": "Label B"}}
        self.plug()
        self.declare(changed(labels=labels, devices=[PLUG | {"labels": ["label_a"]}]))
        await self.start()
        # In the home: a room renamed, a label made and given, another taken away. In the contract: the plug renamed, a room added.
        self.areas.get("area_a").name = "Den"
        self.labels.async_create("made_here")
        self.plug().labels = {"made_here"}
        self.declare(changed(labels=labels, areas=DOCUMENT["areas"] | {"area_b": {"name": "Attic"}}, devices=[PLUG | {"name": "Lamp", "labels": ["label_a", "label_b"]}]))
        archive = self.root / "export.zip"
        info = self.store.export_info("2026-01-02T03:04:05+00:00")
        archive.write_bytes(self.store.export_package(None, await self.runner.actual(), {}, info))
        result = self.panel.import_export.merge_export(archive, self.contract)
        self.assertEqual((result["clashes"], result["unreadable"]), ([], {}))
        expected = {"areas": {"area_a": {"name": "Den", "icon": "mdi:sofa"}, "area_b": {"name": "Attic"}}, "labels": labels | {"made_here": {"name": "made_here"}},
                    "devices": {"example-plug": PLUG | {"name": "Lamp", "labels": ["label_b", "made_here"]}}}
        self.assertEqual(result["documents"], expected)
        self.declare(expected | {"devices": list(expected["devices"].values())})
        # The same export again finds nothing to do, and a deployment makes both agree without a copy of anything.
        self.assertEqual(self.panel.import_export.merge_export(archive, self.contract)["changes"], [])
        await self.start()
        self.assertEqual((await self.exported(), self.preserved(), self.runner.pending), (expected | {"devices": list(expected["devices"].values())}, [], []))
        self.assertEqual((self.areas.get("area_a").name, self.plug().name_by_user, self.plug().labels), ("Den", "Lamp", {"label_b", "made_here"}))

    async def test_an_edit_survives_while_the_area_is_missing_and_is_preserved_when_replaced(self):
        for owner in ("existing", "missing"):
            with self.subTest(owner=owner):
                self.setUp()
                self.runner = None
                self.plug()
                self.declare(changed(areas={}))
                await self.start(owner=owner)
                self.assertIn("Area is missing.", self.problems()[0]["error"])
                self.plug().name_by_user = "Edited"
                await self.runner.attempt()
                self.assertEqual((self.plug().name_by_user, len(self.runner.pending)), ("Edited", 1))
                self.areas.async_create("area_a")
                await self.runner.attempt()
                self.assertEqual((self.plug().name_by_user, self.plug().area_id, self.runner.pending), ("Example Plug", "area_a", []))
                self.assertEqual(self.preserved(), [{"devices": {"connection/mac/00:00:00:00:00:01": {"ref": PLUG["ref"], "name": "Edited", "area_id": None}}}])

    async def test_an_export_reports_an_unreadable_document_and_puts_nothing_in_its_place(self):
        await self.installed()
        self.areas.async_create("added")
        policy = self.panel.section
        reference = self.panel.registry_policy.area_reference("added")
        other = self.definition()._replace(document="other.json", items=policy.ITEMS._replace(
            decode=lambda _content: {"one": {}}, encode=lambda items: json.dumps(items).encode(), wanted=lambda *_: None, references=lambda *_: [reference]))
        self.runner.sections["other"] = self.store.sections["other"] = other
        self.store.path("areas", "areas.json").write_bytes(b"{")
        self.assertIsInstance((await self.runner.actual())["areas"], self.panel.store.InvalidData)

    async def test_an_export_leaves_out_what_was_neither_declared_nor_set(self):
        self.plug()
        self.declare(changed(devices=[{"ref": PLUG["ref"], "name": "Example Plug"}]))
        await self.start()
        self.assertEqual((await self.exported())["devices"], [{"ref": PLUG["ref"], "name": "Example Plug"}])
        self.plug().name_by_user = None
        self.assertEqual((await self.exported())["devices"], [])

    async def test_a_document_survives_decoding_and_encoding(self):
        for section, definition in self.definitions().items():
            document = named(DOCUMENT[section]) if section == "devices" else DOCUMENT[section]
            self.assertEqual(json.loads(definition.items.encode(definition.items.decode(json.dumps(document).encode()))), document)


if __name__ == "__main__":
    unittest.main()
