"""Exercise the entity section, from the contract to an invented HA entity registry."""

import asyncio
import json
from pathlib import Path
from types import SimpleNamespace
import unittest
from unittest.mock import AsyncMock, Mock, patch

from support import ContractCase, load_panel, module

ROOT = Path(__file__).resolve().parents[2] / "integration/ha_panel"


def load(issues, registry, available_areas):
    package = module("test_ha_panel", __path__=[str(ROOT)])
    entity_registry = module(
        "homeassistant.helpers.entity_registry",
        EVENT_ENTITY_REGISTRY_UPDATED="entity_registry_updated",
        async_get=lambda hass: registry,
        async_entries_for_device=lambda registry, device, include_disabled_entities: registry.on_device,
        async_entries_for_label=lambda registry, label: [entry for entry in registry.labelled if label in entry.labels],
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
            area_registry=area_registry, label_registry=label_registry, issue_registry=issues,
            device_registry=module("d", EVENT_DEVICE_REGISTRY_UPDATED="device_registry_updated",
                                   async_get=lambda hass: SimpleNamespace(async_get=hass.known.get, async_get_devices=lambda identifiers: hass.devices.get(next(iter(identifiers)), []))),
        ),
        # The layer also knows accounts and connections and serves pages; nothing here uses that.
        "test_ha_panel.ha.onboarding": Mock(KINDS={}),
        "test_ha_panel.ha.accounts": Mock(KINDS={}),
        "test_ha_panel.ha.connections": Mock(KINDS={}),
        "test_ha_panel.ha.documents": Mock(KINDS={}),
        "test_ha_panel.ha.proxy": Mock(KINDS={}),
        "test_ha_panel.ha.release": Mock(KINDS={}),
        "test_ha_panel.ha.matter": Mock(KINDS={}),
        "test_ha_panel.ha.mqtt": Mock(KINDS={}),
        "test_ha_panel.ha.serve": Mock(),
    }
    panel = load_panel("entity_policy", modules)
    panel.accounts = modules["test_ha_panel.ha.accounts"]
    return panel


class Registry:
    def __init__(self):
        self.entry = None
        self.updates = []

    def async_get_entity_id(self, domain, platform, unique_id):
        if self.entry and (domain, platform, unique_id) == ("sensor", "example", "example/unique"):
            return self.entry.entity_id
        return None

    def async_get(self, entity_id):
        return self.entry if self.entry.entity_id == entity_id else None

    def async_update_entity(self, entity_id, **settings):
        self.updates.append((entity_id, settings))
        for field, value in settings.items():
            setattr(self.entry, "entity_id" if field == "new_entity_id" else field, value)
        return self.entry


REF = {"domain": "sensor", "platform": "example", "uniqueId": "example/unique"}
# What an administrator reads.
NAME = f"{REF['platform']} {REF['domain']} {REF['uniqueId']}"
SETTINGS = {"area_id": "area_a", "name": "Example renamed", "new_entity_id": "sensor.example_renamed", "labels": ["b", "a"], "disabled_by": None}
OTHER = {"ref": {"entityId": "sensor.example_other"}, "hidden": True}


SECRET, EARLIER = "0123456789abcdef" * 4, "fedcba9876543210" * 4


def rule(**settings):
    return {"ref": REF, "settings": settings}


class EntityTest(ContractCase):
    section, document = "entity-manager", "entity-policy.json"

    def setUp(self):
        super().setUp()
        self.issues, self.registry, self.areas = Mock(), Registry(), {"area_a"}
        self.hass = SimpleNamespace(is_stopping=False, state="running", bus=SimpleNamespace(async_listen=Mock()), devices={}, known={},
                                    config_entries=SimpleNamespace(async_get_entry=lambda _id: SimpleNamespace(data={"example_id": SECRET})))
        self.panel = load(self.issues, self.registry, self.areas)

    async def start(self, **options):
        self.registry.updates.clear()
        await super().start(**options)

    def discover(self, **fields):
        self.registry.entry = SimpleNamespace(**({"entity_id": "sensor.example_original", "area_id": None, "name": None, "icon": None,
                                                  "labels": set(), "hidden_by": None, "disabled_by": "user"} | fields))
        return self.registry.entry

    def written(self):
        return {name: value for _, settings in self.registry.updates for name, value in settings.items()}

    def test_only_entity_ids_are_unique(self):
        unique = self.panel.section.ITEMS.unique
        self.assertEqual({key: unique(key) for key in self.panel.section.decode(json.dumps([rule(name="A", new_entity_id="sensor.a")]).encode())},
                         {f"{json.dumps(REF, sort_keys=True)}/name": None, f"{json.dumps(REF, sort_keys=True)}/new_entity_id": "value"})

    async def test_settings_wait_for_their_entity_and_fail_alone(self):
        self.areas.clear()
        self.declare([rule(**SETTINGS) | {"hidden": True}, OTHER])
        await self.start()
        shown = Mock()
        stop = self.runner.subscribe(self.panel.section.status, shown)
        # What only the panel hides needs nothing from the home; waiting is no failure.
        self.assertEqual((len(self.runner.pending), self.problems()), (len(SETTINGS), []))
        entry = self.discover()
        await self.runner.attempt()
        self.assertEqual((entry.name, entry.entity_id, entry.labels, entry.disabled_by), ("Example renamed", "sensor.example_renamed", {"a", "b"}, None))
        failure = {"failures": [{"ref": REF, "errors": {"area_id": "Area is missing."}}]}
        self.assertEqual([call.args[0] for call in shown.call_args_list], [{"failures": []}, failure])
        # Told once, however often it is tried.
        await self.runner.attempt()
        self.assertEqual(shown.call_count, 2)
        self.areas.add("area_a")
        await self.runner.attempt()
        self.assertEqual((entry.area_id, self.runner.pending, shown.call_args.args[0]), ("area_a", [], {"failures": []}))
        stop()
        self.assertEqual(self.runner.listeners, {})

    async def test_an_entity_whose_unique_id_starts_with_a_secret_is_named_by_its_device(self):
        ref = {"domain": "sensor", "platform": "example", "uniqueId": "example-phone/battery_level"}
        self.declare([{"ref": ref, "settings": {"name": "Battery"}}])
        await self.start()
        self.assertEqual((len(self.runner.pending), self.problems()), (1, []))
        # The app registered twice; the entity of the earlier registration is still there.
        entry = self.discover()
        entry.__dict__.update(domain="sensor", platform="example", config_entry_id="entry-1", unique_id=f"{EARLIER}_battery_level")
        self.registry.on_device = [entry]
        self.hass.devices[("example", "example-phone")] = [SimpleNamespace(id="device-1")]
        await self.runner.attempt()
        self.assertEqual((len(self.runner.pending), entry.name), (1, None))
        entry.unique_id = f"{SECRET}_battery_level"
        await self.runner.attempt()
        self.assertEqual((self.runner.pending, entry.name), ([], "Battery"))
        self.assertNotIn(SECRET, json.dumps(json.loads((await self.runner.actual())["entity-manager"])))

    def test_a_unique_id_that_starts_with_a_secret_is_refused_without_quoting_it(self):
        with self.assertRaises(self.panel.section.InvalidData) as refused:
            self.panel.section.validate_policy(json.dumps([{"ref": REF | {"uniqueId": f"{SECRET}_battery_level"}, "hidden": True}]).encode())
        self.assertNotIn(SECRET, str(refused.exception))

    async def test_edits_made_in_home_assistant_survive_and_only_a_changed_setting_is_applied(self):
        entry = self.discover(disabled_by=None)
        self.declare([rule(**SETTINGS)])
        await self.start()
        # The entity ID and empty labels of a new entity are no edits.
        self.assertEqual(self.preserved(), [])
        entry.name, entry.area_id = "Edited", None
        await self.start()
        self.assertEqual(self.written(), {})
        self.declare([rule(**SETTINGS | {"labels": ["a"], "icon": "mdi:eye"})])
        await self.start()
        self.assertEqual((self.written(), entry.name, self.preserved()), ({"labels": {"a"}, "icon": "mdi:eye"}, "Edited", []))

    async def test_a_label_added_in_the_home_stays_and_one_taken_away_in_the_panel_goes(self):
        entry = self.discover(disabled_by=None)
        self.declare([rule(labels=["a"])])
        await self.start()
        entry.labels = {"a", "c"}
        for rules, expected in (([rule(labels=["b"])], {"b", "c"}), ([], {"c"})):
            self.declare(rules)
            await self.start()
            self.assertEqual((entry.labels, self.runner.pending, self.preserved()), (expected, [], []))
        # Nothing declares it, and the panel shows what the home has: an empty list there takes the label away.
        self.store.save("entity-manager", self.document, json.dumps([rule(labels=[])]).encode(), self.store.current_revision("entity-manager", self.document))
        await self.runner.saved("entity-manager")
        self.assertEqual((entry.labels, self.runner.pending), (set(), []))

    async def test_the_contract_wins_a_conflict_and_the_edit_is_preserved(self):
        entry = self.discover(disabled_by=None)
        self.declare([rule(name="One", disabled_by=None)])
        await self.start()
        entry.name = "Edited"
        self.declare([rule(name="Two", disabled_by=None)])
        await self.start()
        self.assertEqual((entry.name, [json.loads(document) for document in self.preserved()]), ("Two", [[rule(name="Edited")]]))

    async def test_an_empty_value_nobody_declared_is_no_edit(self):
        entry = self.discover(name="")
        self.declare([rule(name="One")])
        await self.start()
        self.assertEqual((entry.name, self.preserved()), ("One", []))

    async def test_a_setting_first_declared_as_none_keeps_a_copy_of_what_it_clears(self):
        self.discover()
        self.declare([rule(disabled_by=None)])
        await self.start()
        self.assertEqual([json.loads(document) for document in self.preserved()], [[rule(disabled_by="user")]])

    async def test_removed_settings_go_back_to_the_default_except_the_entity_id(self):
        entry = self.discover()
        self.declare([rule(**SETTINGS), OTHER])
        await self.start()
        self.declare([])
        await self.start()
        self.assertEqual((entry.name, entry.area_id, entry.labels, entry.entity_id), (None, None, set(), "sensor.example_renamed"))
        self.assertEqual((self.runner.pending, self.store.recorded_items("entity-manager")[0]), ([], {}))

    async def test_an_export_has_the_values_of_the_home_and_keeps_those_it_cannot_tell(self):
        entry = self.discover()
        self.declare([rule(name="One", labels=["a"], disabled_by=None), OTHER])
        await self.start()
        entry.name, entry.labels, entry.disabled_by = "Edited", {"b", "a"}, "integration"
        actual = json.loads((await self.runner.actual())["entity-manager"])
        self.assertEqual(actual, [rule(name="Edited", labels=["a", "b"], disabled_by=None, new_entity_id="sensor.example_original"), OTHER])
        self.registry.entry = None
        self.assertEqual(json.loads((await self.runner.actual())["entity-manager"]), [rule(name="One", labels=["a"], disabled_by=None), OTHER])

    async def test_an_export_drops_an_entity_that_is_gone_when_only_its_id_is_declared(self):
        self.declare([rule(new_entity_id="sensor.example_renamed"), OTHER])
        await self.start()
        # It has not appeared yet.
        self.assertEqual(json.loads((await self.runner.actual())["entity-manager"]), [rule(new_entity_id="sensor.example_renamed"), OTHER])
        self.discover()
        await self.runner.attempt()
        await self.runner.record_saved()
        self.registry.entry = None
        self.assertEqual(json.loads((await self.runner.actual())["entity-manager"]), [OTHER])
        # What the panel shows still has it, so that an administrator can decide.
        self.assertEqual(json.loads((await self.runner.actual("entity-manager"))["entity-manager"]), [rule(new_entity_id="sensor.example_renamed"), OTHER])

    async def test_an_export_drops_nothing_when_the_record_cannot_be_read(self):
        self.discover()
        self.declare([rule(new_entity_id="sensor.example_renamed")])
        await self.start()
        self.registry.entry = None
        (self.root / "data/.applied.json").write_text("{broken")
        await self.start(contract=False, saved=False)
        self.assertEqual(json.loads((await self.runner.actual())["entity-manager"]), [rule(new_entity_id="sensor.example_renamed")])

    async def test_an_export_gives_no_two_entities_one_id(self):
        entities = self.panel.wanted.EntitySetting
        other = REF | {"uniqueId": "example/other"}
        self.discover()
        self.declare([rule(name="One", new_entity_id="sensor.wanted")])
        with patch.object(self.registry, "async_update_entity", side_effect=ValueError("in use")):
            await self.start()
        with patch.object(self.runner.home, "belongings", AsyncMock(return_value=[entities(other, "new_entity_id", "sensor.wanted")])):
            exported = json.loads((await self.runner.actual())["entity-manager"])
        self.assertEqual(exported, [rule(name="One", new_entity_id="sensor.wanted")])

    async def test_an_export_has_the_labels_of_an_entity_nobody_declared(self):
        entry = self.discover(domain="sensor", platform="example", unique_id="example/unique", config_entry_id="entry-1", device_id=None, labels={"b", "a"})
        # Another home cannot find this one.
        unusable = SimpleNamespace(**vars(entry) | {"unique_id": "entry-1-level"})
        self.registry.labelled = [entry, unusable]
        found = self.panel.entities.with_label(self.hass, "a")
        self.assertEqual(found, [self.panel.wanted.EntitySetting(REF, "labels", ["a", "b"])])
        self.assertEqual(self.panel.entities.with_label(self.hass, "c"), [])
        self.declare([rule(name="One")])
        await self.start()
        with patch.object(self.runner.home, "belongings", AsyncMock(return_value=found)):
            exported = json.loads((await self.runner.actual())["entity-manager"])
        self.assertEqual(exported, [rule(name="One", labels=["a", "b"])])

    async def test_which_entities_another_home_finds_by_a_reference(self):
        entry = self.discover(domain="sensor", platform="example", unique_id="example/unique", config_entry_id="entry-1", device_id="device-1")
        reference = lambda: self.panel.entities.reference(self.hass, self.registry, entry)
        self.assertEqual(reference(), REF)
        for unusable in ("entry-1-level", 7, ""):
            entry.unique_id = unusable
            self.assertIsNone(reference())
        # A phone's: with the secret nowhere, and only if that finds the same entity.
        entry.unique_id = f"{SECRET}_battery_level"
        phone = SimpleNamespace(id="device-1", identifiers={("example", "example-phone")})
        self.assertIsNone(reference())
        self.hass.known["device-1"] = phone
        self.assertIsNone(reference())
        self.hass.devices["example", "example-phone"], self.registry.on_device = [phone], [entry]
        self.assertEqual(reference(), REF | {"uniqueId": "example-phone/battery_level"})

    async def reminded(self, reminder):
        """Check, and return {kind: the entities it names} of the issues there are."""
        await reminder.check()
        shown = {}
        for name, args, options in self.issues.method_calls:
            if name == "async_delete_issue":
                shown.pop(args[2], None)
            else:
                shown[args[2]] = options["translation_key"], [line.removeprefix("- ") for line in options["translation_placeholders"]["details"].split("\n")]
        return {kind: items for kind, items in shown.values() if kind in ("removed", "unseen")}

    def remind(self):
        reminder = self.panel.missing.Reminder(self.runner, self.runner.home, {"retry_seconds": 60, "unseen_seconds": 86400})
        self.addCleanup(reminder.next_check.update, False)
        self.addCleanup(reminder.patience.update, False)
        reminder.start()
        return reminder

    async def test_an_administrator_is_reminded_of_a_removed_entity_until_its_rule_is_gone(self):
        subject = NAME
        self.discover()
        self.declare([rule(name="One", icon="mdi:eye"), OTHER])
        await self.start()
        reminder = self.remind()
        self.assertEqual(await self.reminded(reminder), {})
        self.registry.entry = None
        self.assertEqual(await self.reminded(reminder), {"removed": [subject]})
        # The same again is not a new issue: one that was ignored stays so.
        calls = len(self.issues.method_calls)
        await reminder.check()
        self.assertEqual(len(self.issues.method_calls), calls)
        entry = self.discover()
        self.assertEqual(await self.reminded(reminder), {})
        self.assertIsNotNone(entry)
        self.registry.entry = None
        self.assertEqual(await self.reminded(reminder), {"removed": [subject]})
        self.store.save(self.section, self.document, json.dumps([OTHER]).encode(), self.store.current_revision(self.section, self.document))
        self.assertIsNone(reminder.next_check.task)
        await self.runner.saved(self.section)
        self.assertIsNotNone(reminder.next_check.task)
        self.assertEqual(await self.reminded(reminder), {})

    async def test_an_entity_that_never_appeared_is_reminded_of_only_after_long(self):
        self.declare([rule(name="One")])
        await self.start()
        reminder = self.remind()
        self.assertEqual(await self.reminded(reminder), {})
        await reminder.lose_patience()
        self.assertEqual(await self.reminded(reminder), {"unseen": [NAME]})
        self.discover()
        await self.runner.attempt()
        self.assertEqual(await self.reminded(reminder), {})

    async def test_only_another_missing_entity_makes_another_issue(self):
        await self.start()
        reminder, names = self.remind(), []
        reminder.home = SimpleNamespace(report=lambda name, failures, kind: names.append((name, len(failures))))
        a, b = (json.dumps({"entityId": f"sensor.{name}"}) for name in "ab")
        for subjects in ({b}, {a, b}, {a}, set(), {b}):
            reminder.show("removed", self.section, subjects)
        first, cleared, both, one, none, again = names
        self.assertEqual((cleared, one, none, again), ((first[0], 0), (both[0], 1), (both[0], 0), first))
        self.assertNotEqual(first[0], both[0])

    async def test_an_entity_id_set_after_a_failed_attempt_is_an_edit(self):
        entry = self.discover()
        self.declare([rule(new_entity_id="sensor.taken")])
        with patch.object(self.registry, "async_update_entity", side_effect=ValueError("in use")):
            await self.start()
            entry.entity_id = "sensor.edited"
            await self.runner.attempt()
        await self.runner.attempt()
        self.assertEqual((entry.entity_id, [json.loads(document) for document in self.preserved()]), ("sensor.taken", [[rule(new_entity_id="sensor.edited")]]))

    def test_settings_refer_to_areas_and_labels(self):
        items = self.panel.section.decode(json.dumps([rule(area_id="area_a", labels=["b", "a"], name="One") | {"hidden": True}, OTHER]).encode())
        references = [reference for key, item in items.items() for reference in self.panel.section.references(key, item)]
        self.assertCountEqual(references, [("registry", "area/area_a"), ("registry", "label/a"), ("registry", "label/b")])

    async def test_a_save_starts_from_what_the_home_has(self):
        entry = self.discover(disabled_by=None)
        self.declare([rule(name="One", icon="mdi:eye")])
        await self.start()
        entry.name = "Edited"
        shown = json.loads((await self.runner.actual("entity-manager"))["entity-manager"])
        self.assertEqual(shown, [rule(name="Edited", icon="mdi:eye")])

        async def save(document):
            self.registry.updates.clear()
            self.store.save(self.section, self.document, json.dumps(document).encode(), self.store.current_revision(self.section, self.document))
            await self.runner.saved(self.section)

        await save([rule(name="Edited", icon="mdi:tag")])
        self.assertEqual((self.written(), entry.name), ({"icon": "mdi:tag"}, "Edited"))
        # Going back to the value first applied is a change too.
        entry.name = "Edited again"
        await save([rule(name="Edited", icon="mdi:tag")])
        self.assertEqual((self.written(), self.preserved()), ({"name": "Edited"}, []))

        self.assertEqual(await self.runner.actual("other"), {})

    async def test_a_save_leaves_what_is_still_pending_compared_with_what_was_applied(self):
        entry = self.discover(disabled_by=None)
        self.declare([rule(area_id="area_a")])
        await self.start()
        self.declare([rule(area_id="area_b")])
        await self.start()
        entry.area_id = "area_c"
        await self.runner.saved(self.section)
        (_, applied), = self.store.recorded_items(self.section)[0].items()
        self.assertEqual((applied, len(self.runner.pending)), ({"value": "area_a"}, 1))

    async def test_displaced_edits_of_one_contract_share_a_copy(self):
        entry = self.discover(disabled_by=None)
        self.declare([rule(name="One", icon="mdi:eye")])
        await self.start()
        entry.name, entry.icon = "Edited", "mdi:pencil"
        self.declare([rule(name="Two", icon="mdi:tag")])
        await self.start()
        self.assertEqual([json.loads(document) for document in self.preserved()], [[rule(name="Edited", icon="mdi:pencil")]])

    async def test_nothing_is_replaced_without_its_copy(self):
        entry = self.discover(disabled_by=None)
        self.declare([rule(name="One")])
        await self.start()
        entry.name = "Edited"
        self.declare([rule(name="Two")])
        self.panel.store.PanelStore.preserve_conflict, preserve = Mock(side_effect=PermissionError(13, "Permission denied")), self.panel.store.PanelStore.preserve_conflict
        await self.start()
        self.assertEqual((entry.name, [problem["error"] for problem in self.problems()]), ("Edited", ["The files could not be used: Permission denied."]))
        self.panel.store.PanelStore.preserve_conflict = preserve
        await self.runner.attempt()
        self.assertEqual((entry.name, len(self.preserved()), self.runner.pending), ("Two", 1, []))

    async def test_many_changes_of_the_home_are_answered_by_one_attempt(self):
        self.declare([rule(name="One")])
        await self.start()
        attempts, attempt = [], self.runner.attempt

        async def counted():
            attempts.append(1)
            await attempt()

        self.runner.attempt = counted
        await self.runner.lock.acquire()
        changes = [asyncio.create_task(self.runner.changed()) for _ in range(20)]
        await asyncio.sleep(0)
        self.runner.lock.release()
        await asyncio.gather(*changes)
        await self.runner.changed()
        self.assertEqual(len(attempts), 2)

    async def test_nothing_is_set_before_onboarding(self):
        self.discover()
        self.panel.accounts.onboarded.return_value = False
        self.declare([rule(**SETTINGS)])
        await self.start(owner="missing")
        self.assertEqual((self.written(), self.problems()), ({}, []))

    async def test_an_unreadable_document_is_shown(self):
        self.declare([])
        await self.start()
        path = self.root / "data/entity-manager/entity-policy.json"
        path.write_text("{}")
        await self.runner.saved("entity-manager")
        self.assertEqual(self.panel.section.status(self.runner.pending), {"failures": [], "error": "Invalid entity policy."})


if __name__ == "__main__":
    unittest.main()
