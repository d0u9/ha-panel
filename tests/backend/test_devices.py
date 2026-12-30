"""Exercise device reconciliation against invented HA config and options flows."""

import importlib
import json
from pathlib import Path
import sys
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, patch

from support import CORE, UTIL, YAML, ContractCase, load_panel, module

ROOT = Path(__file__).resolve().parents[2] / "integration/ha_panel"
MAC = "aa:bb:cc:dd:ee:01"


class InvalidData(ValueError):
    """HA's data_entry_flow.InvalidData: a form rejected its input."""


class UnknownFlow(LookupError):
    pass


async def known_integration(_hass, domain):
    if domain == "unknown":
        raise LookupError(domain)


def stubs(issues):
    return {
        "test_ha_panel": module("test_ha_panel", __path__=[str(ROOT)]),
        "homeassistant": module("homeassistant"),
        "homeassistant.config_entries": module(
            "ce", EVENT_FLOW_DISCOVERED="discovered", SIGNAL_CONFIG_ENTRY_CHANGED="changed", SOURCE_REAUTH="reauth", SOURCE_USER="user", SOURCE_IGNORE="ignore",
            SOURCE_RECONFIGURE="reconfigure", ConfigEntryState=SimpleNamespace(LOADED="loaded")
        ),
        "homeassistant.data_entry_flow": module("def", InvalidData=InvalidData, UnknownFlow=UnknownFlow),
        "homeassistant.const": module("c", EVENT_HOMEASSISTANT_STARTED="started", EVENT_HOMEASSISTANT_CLOSE="close", EVENT_SERVICE_REGISTERED="service_registered"),
        "homeassistant.exceptions": module("e", HomeAssistantError=RuntimeError),
        "homeassistant.helpers": module("homeassistant.helpers", issue_registry=issues),
        "homeassistant.core": CORE,
        "homeassistant.helpers.event": module("ev", async_call_later=Mock()),
        "homeassistant.util": UTIL,
        "homeassistant.helpers.dispatcher": module("d", async_dispatcher_connect=Mock()),
        "yaml": YAML,
        "homeassistant.loader": module("l", IntegrationNotFound=LookupError, async_get_integration=known_integration),
        # The layer also knows registries and accounts and serves pages; nothing here uses that.
        **{f"test_ha_panel.ha.{name}": Mock(KINDS={}, of_connection=Mock(return_value=[])) for name in ("onboarding", "accounts", "entities", "proxy", "registries", "release", "serve", "switches")},
    }


def load(issues, target):
    """Return the module and the Home class it is used with."""
    with patch.dict(sys.modules, stubs(issues)):
        home = importlib.import_module("test_ha_panel.ha.home")
        return importlib.import_module(f"test_ha_panel.{target}"), home.Home


def panel(issues):
    """The modules a change-driven section passes through."""
    return load_panel("devices", stubs(issues))


class Flows:
    """Each flow walks its declared steps; a step answered with the wrong key shows an error.

    Like HA, the progress list holds partial results; configuring a flow without input shows its current step.
    """

    def __init__(self, progress=(), steps=("user", "encryption_key")):
        self.progress, self.steps, self.answers, self.aborted = list(progress), list(steps), [], []
        self.context = None
        # What a finished flow adds; None is a device of another address than the declared one.
        self.create, self.new_mac = Mock(), MAC

    def async_progress_by_handler(self, _handler, match_context=None):
        partial = ("flow_id", "handler", "step_id", "context")
        return [{key: flow[key] for key in partial if key in flow} for flow in self.progress if (match_context or {}).items() <= flow["context"].items()]

    async def async_init(self, _handler, context):
        self.context = context
        return {"type": "form", "flow_id": "own", "step_id": self.steps[0], "context": context}

    async def async_configure(self, flow_id, answer=None):
        if answer is None:
            return next(flow for flow in self.progress if flow["flow_id"] == flow_id)
        self.answers.append(answer)
        if answer.get("host") == "192.0.2.99":
            return {"type": "form", "flow_id": flow_id, "step_id": "user", "errors": {"base": "connection_error"}}
        if answer.get("noise_psk") == "wrong":
            return {"type": "form", "flow_id": flow_id, "step_id": "encryption_key", "errors": {"base": "invalid_psk"}}
        if len(self.answers) < len(self.steps):
            return {"type": "form", "flow_id": flow_id, "step_id": self.steps[len(self.answers)]}
        if self.context and self.context["source"] == "reconfigure":
            return {"type": "abort", "reason": "reconfigure_successful"}
        self.create()
        return {"type": "create_entry"}

    def async_abort(self, flow_id):
        self.aborted.append(flow_id)


class Key(str):
    def __new__(cls, name, value):
        result = super().__new__(cls, name)
        result.value = value
        return result

    def default(self):
        return self.value


class Options:
    """The options form of ESPHome. It asks for the scanning mode only once the device showed that it is a Bluetooth proxy."""

    def __init__(self, allow, scanning=None):
        self.allow, self.scanning, self.saved, self.saves = allow, scanning, None, 0

    async def async_init(self, _entry_id):
        schema = [Key("allow_service_calls", self.allow), Key("subscribe_logs", False)]
        schema += [Key("bluetooth_scanning_mode", self.scanning)] if self.scanning else []
        return {"type": "form", "flow_id": "options", "data_schema": SimpleNamespace(schema=schema)}

    async def async_configure(self, _flow_id, values):
        self.saved = values
        self.saves += 1
        return {"type": "create_entry"}

    def async_abort(self, _flow_id):
        pass


def entry(domain="esphome", source="user", unique_id=MAC, data=None, options=None):
    return SimpleNamespace(domain=domain, entry_id="entry-1", title="Example Board", state="loaded", runtime_data=SimpleNamespace(device_info=None),
                           unique_id=unique_id, source=source, data=data or {}, options={"allow_service_calls": False} if options is None else options)


class Hass:
    def __init__(self, flows, entry=None, options=None, domain="esphome"):
        self.bus = SimpleNamespace(async_listen=Mock())
        self.is_stopping, self.state = False, "running"
        self.config_entries = SimpleNamespace(
            flow=flows, options=options or Options(False), async_entries=lambda name=None: [entry] if entry and name in (None, domain) else []
        )


        if flows and entry is None:
            flows.create = lambda: self.add(flows.new_mac)

    def add(self, mac):
        self.config_entries.async_entries = lambda name=None: [entry(name, unique_id=mac)]


def board(mac=MAC, integration="esphome", **settings):
    return {"ref": {"connection": ["mac", mac]}, "integration": integration, **settings}


def exported(**settings):
    """The document of one ESPHome device."""
    return {"example-0": board(**settings)}


class DevicesTest(ContractCase):
    section, document = "devices", "devices.json"

    def home(self, flows=None, entry=None, options=None, domain="esphome"):
        self.issues, self.flows, self.options, self.removed = Mock(), flows or Flows(), options or Options(False), []
        self.hass = Hass(self.flows, entry, self.options, domain)
        self.panel = panel(self.issues)

        async def remove(entry_id):
            self.removed.append(entry_id)
            self.hass.config_entries.async_entries = lambda name=None: []

        self.hass.config_entries.async_remove = remove

    def declare_devices(self, devices, keys=None, integration="esphome"):
        """Each device by its MAC and what is declared of its connection."""
        self.declare({f"example-{number}": board(integration=integration, **device) for number, device in enumerate(devices)})
        (self.contract / "credentials.json").write_text(json.dumps({integration: keys or {}}))

    def errors(self):
        return [problem["error"] for problem in self.problems()]

    async def test_discovered_device_is_confirmed_with_its_key(self):
        self.home(Flows([{"type": "form", "flow_id": "found", "step_id": "discovery_confirm", "context": {"unique_id": MAC}}],
                        steps=("discovery_confirm", "encryption_key")))
        self.declare_devices([{"mac": MAC}], {MAC: "key"})
        await self.start()
        self.assertEqual((self.flows.answers, self.problems(), self.runner.pending), ([{}, {"noise_psk": "key"}], [], []))

    async def test_a_device_that_is_not_there_yet_waits_and_is_retried(self):
        for device in ({"mac": MAC}, {"mac": MAC, "host": "192.0.2.99"}):
            with self.subTest(device=device):
                self.home()
                self.declare_devices([device], {MAC: "key"})
                await self.start()
                # Waiting is not a failure: no repair is raised.
                self.assertEqual((self.problems(), self.flows.aborted), ([], ["own"] if "host" in device else []))
                self.assertIsNotNone(self.runner.retry_timer.task)

    async def test_a_new_device_gets_its_declared_actions(self):
        found = {"type": "form", "flow_id": "found", "step_id": "discovery_confirm", "context": {"unique_id": MAC}}
        for flows, device in ((Flows(steps=("user",)), {"host": "192.0.2.10"}), (Flows([found], steps=("discovery_confirm",)), {})):
            for allow in (True, False):
                with self.subTest(device=device, allow=allow):
                    flows.answers.clear()
                    self.home(flows)
                    self.declare_devices([{"mac": MAC, "allow_actions": allow} | device])
                    await self.start()
                    # A new entry allows none.
                    self.assertEqual((self.options.saved or {}).get("allow_service_calls", False), allow)
                    self.assertEqual((self.problems(), self.runner.pending), ([], []))

    async def test_another_device_at_the_declared_address_is_reported(self):
        self.home(Flows(steps=("user",)))
        self.flows.new_mac = "aa:bb:cc:dd:ee:02"
        self.declare_devices([{"mac": MAC, "host": "192.0.2.10"}])
        await self.start()
        self.assertEqual(self.errors(), ["Another device answers at its address."])
        # Another try would connect that one again.
        self.assertIsNone(self.runner.retry_timer.task)

    async def test_own_flow_that_cannot_finish_is_dropped_and_reported(self):
        self.home()
        self.declare_devices([{"mac": MAC, "host": "192.0.2.10"}], {MAC: "wrong"})
        await self.start()
        self.assertEqual((self.flows.answers[0], self.flows.aborted), ({"host": "192.0.2.10", "port": 6053}, ["own"]))
        self.assertEqual([problem["item"] for problem in self.problems()], [f"esphome/{MAC}"])

    async def test_an_unchanged_declaration_leaves_the_connection_alone(self):
        self.home(entry=entry(data={"noise_psk": "key", "host": "192.0.2.30", "port": 6053}))
        self.declare_devices([{"mac": MAC, "host": "192.0.2.10", "allow_actions": True, "encrypted": True}], {MAC: "key"})
        await self.start()
        # Home Assistant's own address stays on the first declaration.
        self.assertEqual((self.flows.answers, self.options.saved["allow_service_calls"], self.runner.pending), ([], True, []))
        self.options.saved = None
        await self.start()
        self.assertEqual((self.options.saved, self.runner.pending), (None, []))

    async def test_a_changed_key_waits_until_home_assistant_asks_for_it(self):
        known = entry(data={"noise_psk": "old"})
        self.home(Flows(steps=("reauth_confirm",)), known)
        device = {"mac": MAC, "encrypted": True}
        self.declare_devices([device], {MAC: "old"})
        await self.start()
        self.declare_devices([device], {MAC: "new"})
        await self.start()
        self.assertEqual((self.flows.answers, self.problems(), len(self.runner.pending)), ([], [], 1))
        self.flows.progress.append({"type": "form", "flow_id": "reauth", "step_id": "reauth_confirm", "context": {"source": "reauth", "entry_id": "entry-1"}})
        known.data["noise_psk"] = "new"
        await self.runner.attempt()
        self.assertEqual((self.flows.answers, self.runner.pending, self.options.saved), ([{"noise_psk": "new"}], [], None))

    async def test_a_changed_address_is_reconfigured(self):
        self.home(Flows(steps=("user",)), entry(data={"host": "192.0.2.10", "port": 6053}))
        self.declare_devices([{"mac": MAC, "host": "192.0.2.10"}])
        await self.start()
        self.declare_devices([{"mac": MAC, "host": "192.0.2.11"}])
        await self.start()
        self.assertEqual((self.flows.answers, self.flows.context["source"], self.runner.pending), ([{"host": "192.0.2.11", "port": 6053}], "reconfigure", []))

    async def test_a_new_key_at_a_new_address_is_taken_there(self):
        # Home Assistant asks for a key only when the device refuses the old one, and at the old address nothing answers.
        known = entry(data={"host": "192.0.2.10", "port": 6053, "noise_psk": "old"})
        self.home(Flows(steps=("user", "encryption_key")), known)
        device = {"mac": MAC, "host": "192.0.2.10", "encrypted": True}
        self.declare_devices([device], {MAC: "old"})
        await self.start()
        configure = self.flows.async_configure

        async def refused_or_taken(flow_id, answer=None):
            if self.flows.context["source"] == "reconfigure":
                # It tries the old key only.
                return {"type": "form", "flow_id": flow_id, "step_id": "user", "errors": {"base": "invalid_psk"}}
            result = await configure(flow_id, answer)
            if result["type"] == "create_entry":
                known.data |= self.flows.answers[0] | self.flows.answers[1]
                return {"type": "abort", "reason": "already_configured_updates"}
            return result

        self.flows.async_configure = refused_or_taken
        self.declare_devices([device | {"host": "192.0.2.11"}], {MAC: "new"})
        await self.start()
        self.assertEqual((known.data["host"], known.data["noise_psk"], self.problems(), self.runner.pending), ("192.0.2.11", "new", [], []))

    async def test_a_removed_device_loses_its_entry_but_an_ignored_or_undeclared_one_does_not(self):
        self.home(entry=entry())
        self.declare_devices([{"mac": MAC}])
        await self.start()
        self.declare({})
        await self.start()
        self.assertEqual((self.removed, self.runner.pending), (["entry-1"], []))
        await self.start()
        self.assertEqual(self.removed, ["entry-1"])
        self.home(entry=entry())
        await self.start()
        self.assertEqual(self.removed, [])

    async def test_actions_follow_only_a_declaration(self):
        # An old entry has no such option, and ESPHome allows actions then.
        self.home(entry=entry(options={}), options=Options(True))
        self.declare_devices([{"mac": MAC}])
        await self.start()
        self.assertIsNone(self.options.saved)
        self.declare_devices([{"mac": MAC, "allow_actions": False}])
        await self.start()
        self.assertEqual((self.options.saved["allow_service_calls"], len(self.preserved())), (False, 1))

    async def test_a_declared_scanning_mode_reaches_the_bluetooth_proxy(self):
        # Home Assistant takes the first mode from the firmware; on a passive proxy some sensors never send a new value.
        self.home(entry=entry(options={"allow_service_calls": True, "bluetooth_scanning_mode": "passive"}), options=Options(True, "passive"))
        self.declare_devices([{"mac": MAC, "bluetooth_scanning_mode": "auto"}])
        await self.start()
        self.assertEqual(self.options.saved, {"allow_service_calls": True, "subscribe_logs": False, "bluetooth_scanning_mode": "auto"})
        self.assertEqual((self.problems(), self.runner.pending), ([], []))
        # Nobody chose passive, so nothing is kept of it.
        self.assertEqual(self.preserved(), [])

    async def test_a_scanning_mode_chosen_in_home_assistant_is_kept_when_it_is_replaced(self):
        self.home(entry=entry(options={"allow_service_calls": False, "bluetooth_scanning_mode": "active"}), options=Options(False, "active"))
        self.declare_devices([{"mac": MAC, "bluetooth_scanning_mode": "auto"}])
        await self.start()
        self.assertEqual(len(self.preserved()), 1)

    async def test_passive_chosen_over_a_declared_mode_is_kept_when_the_declaration_goes(self):
        known = entry(options={"allow_service_calls": False, "bluetooth_scanning_mode": "auto"})
        self.home(entry=known, options=Options(False, "auto"))
        self.declare_devices([{"mac": MAC, "bluetooth_scanning_mode": "auto"}])
        await self.start()
        known.options["bluetooth_scanning_mode"] = self.options.scanning = "passive"
        self.declare_devices([{"mac": MAC}])
        await self.start()
        self.assertEqual(self.options.saved["bluetooth_scanning_mode"], "auto")
        self.assertEqual([json.loads(copy) for copy in self.preserved()], [{f"connection/mac/{MAC}": board(bluetooth_scanning_mode="passive")}])

    async def test_a_kept_copy_is_compared_with_what_the_home_has(self):
        # subscribe_logs is not declared and still on: only the mode is another one now.
        known = entry(options={"allow_service_calls": False, "subscribe_logs": True, "bluetooth_scanning_mode": "active"})
        self.home(entry=known, options=Options(False, "active"))
        self.declare_devices([{"mac": MAC, "bluetooth_scanning_mode": "auto"}])
        await self.start()
        known.options["bluetooth_scanning_mode"] = "auto"
        copy, = (await self.panel.conflicts.compared(self.store, self.runner.actual))["devices"]["conflicts"]
        self.assertEqual(copy["differences"], [{"what": f"esphome/{MAC}, bluetooth_scanning_mode", "kept": "active", "now": "auto"}])

    async def test_a_scanning_mode_nobody_declared_stays(self):
        self.home(entry=entry(options={"allow_service_calls": False, "bluetooth_scanning_mode": "active"}), options=Options(False, "active"))
        self.declare_devices([{"mac": MAC, "allow_actions": True}])
        await self.start()
        self.assertEqual(self.options.saved["bluetooth_scanning_mode"], "active")

    async def test_actions_and_scanning_mode_are_saved_together(self):
        # Each save makes Home Assistant connect to the device again.
        self.home(entry=entry(options={"allow_service_calls": False, "bluetooth_scanning_mode": "passive"}), options=Options(False, "passive"))
        self.declare_devices([{"mac": MAC, "allow_actions": True, "bluetooth_scanning_mode": "auto"}])
        await self.start()
        self.assertEqual((self.options.saved["allow_service_calls"], self.options.saved["bluetooth_scanning_mode"], self.options.saves), (True, "auto", 1))

    async def test_the_scanning_mode_of_a_new_device_waits_until_it_shows_that_it_is_a_proxy(self):
        self.home(Flows(steps=("user",)))
        self.declare_devices([{"mac": MAC, "host": "192.0.2.10", "bluetooth_scanning_mode": "auto"}])
        await self.start()
        self.assertEqual((self.options.saved, self.problems(), len(self.runner.pending)), (None, [], 1))
        self.options.scanning = "passive"
        await self.runner.attempt()
        self.assertEqual((self.options.saved["bluetooth_scanning_mode"], self.runner.pending), ("auto", []))

    async def test_a_connected_device_that_is_no_proxy_says_what_to_do_about_its_scanning_mode(self):
        known = entry()
        known.runtime_data.device_info = object()
        self.home(entry=known)
        self.declare_devices([{"mac": MAC, "bluetooth_scanning_mode": "auto"}])
        await self.start()
        error, = self.errors()
        self.assertIn("Example Board is connected", error)
        self.assertIn("Remove bluetooth_scanning_mode", error)

    async def test_a_passive_proxy_is_shown_until_its_mode_is_declared_or_changed(self):
        known = entry(options={"allow_service_calls": False, "bluetooth_scanning_mode": "passive"})
        self.home(entry=known, options=Options(False, "passive"))

        def shown():
            return [call.kwargs["translation_placeholders"]["name"] for call in self.issues.async_create_issue.call_args_list
                    if call.kwargs["translation_key"] == "passive_proxy"]

        self.declare_devices([{"mac": MAC}])
        await self.start()
        self.assertEqual(shown(), ["Example Board"])
        self.issues.reset_mock()
        known.options["bluetooth_scanning_mode"] = "auto"
        await self.runner.check_concerns()
        self.assertEqual(shown(), [])
        known.options["bluetooth_scanning_mode"] = "passive"
        self.declare_devices([{"mac": MAC, "bluetooth_scanning_mode": "passive"}])
        await self.start()
        self.assertEqual(shown(), [])

    async def test_an_option_the_panel_does_not_know_is_named_as_not_exported(self):
        self.home(entry=entry(options={"allow_service_calls": False, "subscribe_logs": True, "example_option": 1}))
        self.declare_devices([{"mac": MAC}])
        await self.start()
        self.assertEqual(await self.runner.left_out(), {"devices": [{"item": f"Example Board (esphome/{MAC})", "options": ["example_option"]}]})
        self.assertEqual(json.loads((await self.runner.actual())["devices"]), exported(subscribe_logs=True))

    async def test_an_export_has_the_scanning_mode_of_a_bluetooth_proxy(self):
        # Also the default: a new home would take the firmware's.
        for mode in ("auto", "active"):
            with self.subTest(mode=mode):
                self.home(entry=entry(options={"allow_service_calls": False, "bluetooth_scanning_mode": mode}), options=Options(False, mode))
                self.declare_devices([{"mac": MAC}])
                await self.start()
                actual = await self.runner.actual()
                self.assertEqual(json.loads(actual["devices"]), exported(bluetooth_scanning_mode=mode))

    async def test_an_export_declares_passive_only_when_it_was_declared(self):
        # Otherwise a home made from the export would keep it for good, and nothing would say so.
        for declared, expected, left_out in (({}, {}, ["bluetooth_scanning_mode"]), ({"bluetooth_scanning_mode": "passive"},) * 2 + ([],)):
            with self.subTest(declared=declared):
                self.home(entry=entry(options={"allow_service_calls": False, "bluetooth_scanning_mode": "passive"}), options=Options(False, "passive"))
                self.declare_devices([{"mac": MAC} | declared])
                await self.start()
                self.assertEqual(json.loads((await self.runner.actual())["devices"]), exported(**expected))
                self.assertEqual([name for one in (await self.runner.left_out()).get("devices", []) for name in one["options"]], left_out)

    async def test_a_key_changed_in_home_assistant_holds_nothing_else_back(self):
        known = entry(data={"noise_psk": "key"})
        self.home(entry=known)
        self.declare_devices([{"mac": MAC, "encrypted": True}], {MAC: "key"})
        await self.start()
        known.data["noise_psk"] = "edited"
        self.declare_devices([{"mac": MAC, "encrypted": True, "allow_actions": True}], {MAC: "key"})
        await self.start()
        self.assertEqual((self.options.saved["allow_service_calls"], self.runner.pending), (True, []))

    async def test_a_device_without_secret_or_settings_is_applied_once(self):
        known = entry()
        self.home(entry=known)
        self.declare_devices([{"mac": MAC}])
        await self.start()
        self.assertEqual(self.panel.items.outstanding(self.store, self.section, lambda name: None), [])
        # What is off in Home Assistant and not declared is no setting.
        self.assertEqual(json.loads((await self.runner.actual())["devices"]), exported())
        # Ignored since: that is the administrator's choice, not the connection that was declared.
        known.source = "ignore"
        self.declare({})
        await self.start()
        self.assertEqual((self.removed, self.runner.pending), ([], []))

    async def test_new_miio_device_is_added_manually_with_its_token(self):
        self.home(Flows(steps=("cloud", "manual")))
        self.declare_devices([{"mac": MAC, "host": "192.0.2.20"}], {MAC: "token"}, "xiaomi_miio")
        await self.start()
        self.assertEqual((self.flows.answers, self.problems()), ([{"manual": True}, {"host": "192.0.2.20", "token": "token"}], []))

    async def test_device_without_its_required_secret_is_refused(self):
        for integration, device in (("xiaomi_miio", {"mac": MAC, "host": "192.0.2.20"}), ("esphome", {"mac": MAC, "encrypted": True})):
            with self.subTest(integration=integration):
                self.home()
                self.declare_devices([device], {}, integration)
                await self.start()
                self.assertEqual((self.flows.answers, self.errors()), ([], ["Its secret is missing in the credentials file."]))

    async def test_miio_device_is_reconfigured_only_for_what_changed(self):
        self.home(Flows(steps=("reconfigure",)), entry("xiaomi_miio", data={"host": "192.0.2.20", "token": "token"}), domain="xiaomi_miio")
        self.declare_devices([{"mac": MAC, "host": "192.0.2.20"}], {MAC: "token"}, "xiaomi_miio")
        await self.start()
        self.assertEqual(self.flows.answers, [])
        # Edited in Home Assistant; then only the token changes in the contract.
        self.hass.config_entries.async_entries()[0].data["host"] = "192.0.2.21"
        self.declare_devices([{"mac": MAC, "host": "192.0.2.20"}], {MAC: "new"}, "xiaomi_miio")
        await self.start()
        self.assertEqual(self.flows.answers, [{"host": "192.0.2.21", "token": "new"}])

    async def test_generic_device_confirms_discovery_in_any_case_and_reports_the_rest(self):
        upper = MAC.upper()
        empty = SimpleNamespace(schema={})
        found = {"type": "form", "flow_id": "found", "step_id": "bluetooth_confirm", "data_schema": empty, "context": {"unique_id": upper}}
        self.home(Flows([found], steps=("bluetooth_confirm",)))
        self.declare_devices([{"mac": upper}], {}, "bthome")
        await self.start()
        self.assertEqual((self.flows.answers, self.problems()), ([{}], []))

    async def test_an_encrypted_generic_device_gets_its_key(self):
        asks = SimpleNamespace(schema={"bindkey": str})
        found = {"type": "form", "flow_id": "found", "step_id": "get_encryption_key", "data_schema": asks, "context": {"unique_id": MAC}}
        self.home(Flows([found], steps=("get_encryption_key",)))
        self.declare_devices([{"mac": MAC, "encrypted": True}], {MAC: "key"}, "bthome")
        await self.start()
        self.assertEqual((self.flows.answers, self.problems(), self.runner.pending), ([{"bindkey": "key"}], [], []))
        # Without its key it is refused, and says which device.
        self.home(Flows([found]))
        self.declare_devices([{"mac": MAC, "encrypted": True}], {}, "bthome")
        await self.start()
        self.assertEqual((self.flows.answers, self.errors()), ([], ["Its secret is missing in the credentials file."]))

    async def test_a_key_is_given_only_to_a_form_that_asks_for_nothing_else(self):
        for fields in ({"pin": str}, {"bindkey": str, "address": str}):
            with self.subTest(fields=list(fields)):
                asks = SimpleNamespace(schema=fields)
                self.home(Flows([{"type": "form", "flow_id": "found", "step_id": "user", "data_schema": asks, "context": {"unique_id": MAC}}]))
                self.declare_devices([{"mac": MAC, "encrypted": True}], {MAC: "key"}, "bthome")
                await self.start()
                self.assertEqual((self.flows.answers, self.errors()), ([], ["Stopped at user: no answer"]))

    async def test_an_export_shows_that_a_declared_key_is_gone(self):
        known = entry("bthome", data={"bindkey": "key"})
        self.home(entry=known, domain="bthome")
        self.declare_devices([{"mac": MAC, "encrypted": True}], {MAC: "key"}, "bthome")
        await self.start()
        known.data.clear()
        self.assertEqual(json.loads((await self.runner.actual())["devices"]), {"example-0": board(integration="bthome", encrypted=False)})

    async def test_a_changed_key_of_a_generic_device_is_taken_when_home_assistant_asks(self):
        known = entry("bthome", data={"bindkey": "old"})
        self.home(Flows(steps=("get_encryption_key",)), known, domain="bthome")
        device = {"mac": MAC, "encrypted": True}
        self.declare_devices([device], {MAC: "old"}, "bthome")
        await self.start()
        self.assertEqual((self.flows.answers, self.runner.pending), ([], []))
        self.declare_devices([device], {MAC: "new"}, "bthome")
        await self.start()
        self.assertEqual((self.flows.answers, self.problems(), len(self.runner.pending)), ([], [], 1))
        asks = SimpleNamespace(schema={"bindkey": str})
        self.flows.progress.append({"type": "form", "flow_id": "again", "step_id": "get_encryption_key", "data_schema": asks,
                                    "context": {"source": "reauth", "entry_id": "entry-1"}})
        known.data["bindkey"] = "new"
        await self.runner.attempt()
        self.assertEqual((self.flows.answers, self.runner.pending), ([{"bindkey": "new"}], []))
        self.assertEqual(json.loads((await self.runner.actual())["devices"]), {"example-0": board(integration="bthome", encrypted=True)})

    async def test_an_unknown_integration_and_an_ignored_device_are_reported(self):
        self.home()
        self.declare_devices([{"mac": MAC}], {}, "unknown")
        await self.start()
        self.assertEqual(self.errors(), ["No such integration."])
        self.home(entry=entry("bthome", source="ignore", unique_id=MAC.upper()), domain="bthome")
        self.declare_devices([{"mac": MAC}], {}, "bthome")
        await self.start()
        self.assertEqual(self.errors(), ["Ignored in HA."])

    async def test_generic_device_stops_at_a_form_that_needs_input(self):
        asks = SimpleNamespace(schema={"bindkey": str})
        found = {"type": "form", "flow_id": "found", "step_id": "get_encryption_key", "data_schema": asks, "context": {"unique_id": MAC}}
        self.home(Flows([found]))
        self.declare_devices([{"mac": MAC}], {}, "bthome")
        await self.start()
        self.assertEqual((self.flows.answers, self.flows.aborted), ([], []))
        self.assertIn("get_encryption_key", self.errors()[0])

    async def test_an_export_declares_a_key_the_home_needs_and_drops_a_deleted_device(self):
        known = entry(data={"noise_psk": "invented-key", "host": "192.0.2.30"}, options={"allow_service_calls": True})
        self.home(entry=known)
        self.declare_devices([{"mac": MAC}])
        await self.start()
        actual = await self.runner.actual()
        self.assertEqual(json.loads(actual["devices"]), exported(allow_actions=True, encrypted=True))
        self.assertEqual(self.panel.section.ITEMS.needed(actual["devices"]), [f"esphome/{MAC}"])
        self.hass.config_entries.async_entries = lambda name=None: []
        self.assertEqual(json.loads((await self.runner.actual())["devices"]), {})

    def test_the_contract_accepts_each_integration_and_rejects_the_rest(self):
        devices = panel(Mock()).section
        esphome = board(host="192.0.2.10", port=6053, allow_actions=True, bluetooth_scanning_mode="auto")
        miio = board("00:00:00:00:00:02", "xiaomi_miio", host="192.0.2.20")
        thermometer = {"ref": {"connection": ["bluetooth", "00:00:00:00:0a:03"]}, "integration": "bthome", "name": "Example", "labels": ["b", "a"]}
        phone = {"ref": {"identifier": ["mobile_app", "Example"]}, "area_id": None}
        decoded = devices.decode_devices(json.dumps({"one": esphome, "two": miio, "three": thermometer, "four": phone}))
        self.assertEqual([device["ref"] for device in decoded.values()], [esphome["ref"], miio["ref"], {"connection": ["bluetooth", "00:00:00:00:0A:03"]}, phone["ref"]])
        for document in (
            {"one": esphome, "two": board(MAC.upper(), "bthome")},
            {"one": board(integration="bthome", host="192.0.2.10")},
            {"one": board(integration="Bad-Name")},
            {"one": esphome | {"port": 70000}},
            {"one": esphome | {"key": "secret"}},
            {"one": esphome | {"mac": MAC}},
            {"one": esphome | {"allow_actions": "yes"}},
            {"one": esphome | {"bluetooth_scanning_mode": "fast"}},
            {"one": esphome | {"subscribe_logs": "yes"}},
            {"one": board(integration="xiaomi_miio")},
            {"one": miio | {"token": "secret"}},
            {"one": phone | {"integration": "bthome"}},
            {"one": phone | {"host": "192.0.2.10"}},
            {"one": {"ref": phone["ref"]}},
            {"one": {"ref": {"serial": ["example", "one"]}, "name": "Example"}},
            {"one": {"ref": {"identifier": ["example"]}, "name": "Example"}},
            {"one": phone | {"name": " "}},
            {"one": phone | {"area_id": "Not an ID"}},
            {"one": phone | {"labels": "a"}},
            {" ": phone},
            {"esphome": [{"mac": MAC}]},
            [phone],
        ):
            with self.subTest(document=document), self.assertRaises(ValueError):
                devices.decode_devices(json.dumps(document))

    def test_the_parts_of_a_device_make_the_document_again(self):
        devices = panel(Mock()).section
        document = {
            "example-board": board(name="Desk", area_id="area_a", labels=["a", "b"], allow_actions=False),
            "example-thermometer": {"ref": {"connection": ["bluetooth", "00:00:00:00:0A:03"]}, "integration": "bthome"},
            "example-phone": {"ref": {"identifier": ["mobile_app", "Example"]}, "area_id": None},
            "identifier/example/unnamed": {"ref": {"identifier": ["example", "unnamed"]}, "labels": ["a"]},
        }
        items = devices.decode(json.dumps(document))
        self.assertEqual(json.loads(devices.encode(items)), document)
        # A device removed in the home leaves its identifier behind, which alone is no device.
        self.assertEqual(json.loads(devices.encode({key: item for key, item in items.items() if key.startswith("identifier/")})), {})

    def test_two_devices_with_one_identifier_are_both_kept(self):
        devices = panel(Mock()).section
        refs = [{"identifier": ["example", name]} for name in ("one", "two")]
        items = devices.decode(json.dumps({"same": {"ref": refs[0], "name": "One"}})) | devices.decode(json.dumps({"same": {"ref": refs[1], "name": "Two"}}))
        self.assertEqual(json.loads(devices.encode(items)), {"same": {"ref": refs[0], "name": "One"}, "identifier/example/two": {"ref": refs[1], "name": "Two"}})

    async def test_a_concern_is_looked_for_when_a_connection_changes_and_only_then(self):
        self.home(entry=entry())
        self.declare_devices([{"mac": MAC}])
        with patch.object(self.panel.Home, "watch", autospec=True) as watch:
            await self.start()
        self.assertIn((self.panel.wanted.ConnectedDevice,), [call.args[1] for call in watch.call_args_list if call.args[2] == self.runner.check_concerns])

    async def test_a_new_identifier_is_no_new_device(self):
        self.home(entry=entry())
        self.declare_devices([{"mac": MAC}])
        await self.start()
        self.declare({"another-name": board()})
        await self.start()
        self.assertEqual((self.removed, self.flows.answers, self.runner.pending, self.preserved()), ([], [], [], []))
        self.assertEqual((self.stored(), json.loads((await self.runner.actual())["devices"])), ({"another-name": board()},) * 2)

    async def test_a_device_that_stays_only_placed_loses_its_connection(self):
        self.home(entry=entry())
        self.declare({"example-0": board()})
        await self.start()
        self.declare({"example-0": {"ref": board()["ref"], "name": "Desk"}})
        await self.start()
        self.assertEqual(self.removed, ["entry-1"])


if __name__ == "__main__":
    unittest.main()
