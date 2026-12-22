"""Exercise device reconciliation against invented HA config and options flows."""

import importlib
import json
from pathlib import Path
import sys
import tempfile
from types import ModuleType, SimpleNamespace
import unittest
from unittest.mock import Mock, patch

ROOT = Path(__file__).resolve().parents[2] / "integration/ha_panel"
MAC = "aa:bb:cc:dd:ee:01"


def module(name, **fields):
    result = ModuleType(name)
    result.__dict__.update(fields)
    return result


class InvalidData(ValueError):
    """HA's data_entry_flow.InvalidData: a form rejected its input."""


class UnknownFlow(LookupError):
    pass


async def known_integration(_hass, domain):
    if domain == "unknown":
        raise LookupError(domain)


def load(issues, target="devices"):
    """Return the module and the Home class it is used with."""
    modules = {
        "test_ha_panel": module("test_ha_panel", __path__=[str(ROOT)]),
        "homeassistant": module("homeassistant"),
        "homeassistant.config_entries": module(
            "ce", EVENT_FLOW_DISCOVERED="discovered", SIGNAL_CONFIG_ENTRY_CHANGED="changed", SOURCE_REAUTH="reauth", SOURCE_USER="user", SOURCE_IGNORE="ignore",
            SOURCE_RECONFIGURE="reconfigure"
        ),
        "homeassistant.data_entry_flow": module("def", InvalidData=InvalidData, UnknownFlow=UnknownFlow),
        "homeassistant.const": module("c", EVENT_HOMEASSISTANT_STARTED="started", EVENT_SERVICE_REGISTERED="service_registered"),
        "homeassistant.exceptions": module("e", HomeAssistantError=RuntimeError),
        "homeassistant.helpers": module("homeassistant.helpers", issue_registry=issues),
        "homeassistant.helpers.dispatcher": module("d", async_dispatcher_connect=Mock()),
        "yaml": module("yaml", safe_load=json.loads, YAMLError=ValueError),
        "homeassistant.loader": module("l", IntegrationNotFound=LookupError, async_get_integration=known_integration),
        # The layer also knows registries and accounts and serves pages; nothing here uses that.
        **{f"test_ha_panel.ha.{name}": Mock(KINDS={}) for name in ("accounts", "entities", "proxy", "registries", "release", "serve")},
    }
    with patch.dict(sys.modules, modules):
        home = importlib.import_module("test_ha_panel.ha.home")
        return importlib.import_module(f"test_ha_panel.{target}"), home.Home


class Flows:
    """Each flow walks its declared steps; a step answered with the wrong key shows an error.

    Like HA, the progress list holds partial results; configuring a flow without input shows its current step.
    """

    def __init__(self, progress=(), steps=("user", "encryption_key")):
        self.progress, self.steps, self.answers, self.aborted = list(progress), list(steps), [], []

    def async_progress_by_handler(self, _handler, match_context=None):
        partial = ("flow_id", "handler", "step_id", "context")
        return [{key: flow[key] for key in partial if key in flow} for flow in self.progress if (match_context or {}).items() <= flow["context"].items()]

    async def async_init(self, _handler, context):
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
    def __init__(self, allow):
        self.allow, self.saved = allow, None

    async def async_init(self, _entry_id):
        schema = [Key("allow_service_calls", self.allow), Key("subscribe_logs", False)]
        return {"type": "form", "flow_id": "options", "data_schema": SimpleNamespace(schema=schema)}

    async def async_configure(self, _flow_id, values):
        self.saved = values
        return {"type": "create_entry"}

    def async_abort(self, _flow_id):
        pass


class Hass:
    def __init__(self, flows, entry=None, options=None, domain="esphome"):
        self.bus = SimpleNamespace(async_listen=Mock())
        self.config_entries = SimpleNamespace(
            flow=flows, options=options or Options(False), async_entries=lambda name=None: [entry] if entry and name in (None, domain) else []
        )


class DevicePolicyTest(unittest.IsolatedAsyncioTestCase):
    def policy(self, hass, devices, keys, integration="esphome"):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        credentials = Path(folder.name, "credentials.json")
        credentials.write_text(json.dumps({integration: keys}))
        store = SimpleNamespace(read=lambda *args: (json.dumps({integration: devices}).encode(), "", ""))
        self.issues = Mock()
        devices_module, home = load(self.issues)
        policy = devices_module.DevicePolicy(home(hass), store, Mock(), str(credentials))
        self.addCleanup(policy.retry_timer.update, False)
        return policy

    def problems(self):
        return json.loads(self.issues.async_create_issue.call_args.kwargs["translation_placeholders"]["details"])

    async def test_discovered_device_is_confirmed_with_its_key(self):
        flows = Flows([{"type": "form", "flow_id": "found", "step_id": "discovery_confirm", "context": {"unique_id": MAC}}],
                      steps=("discovery_confirm", "encryption_key"))
        await self.policy(Hass(flows), [{"mac": MAC}], {MAC: "key"}).reconcile()
        self.assertEqual(flows.answers, [{}, {"noise_psk": "key"}])
        self.issues.async_delete_issue.assert_called_once()

    async def test_undiscovered_device_without_host_waits_as_missing(self):
        await self.policy(Hass(Flows()), [{"mac": MAC}], {MAC: "key"}).reconcile()
        # Waiting for discovery is not a failure: no repair is raised, and a stale one is cleared.
        self.issues.async_create_issue.assert_not_called()
        self.issues.async_delete_issue.assert_called_once()

    async def test_own_flow_that_cannot_finish_is_dropped_and_reported(self):
        flows = Flows()
        await self.policy(Hass(flows), [{"mac": MAC, "host": "192.0.2.10"}], {MAC: "wrong"}).reconcile()
        self.assertEqual(flows.answers[0], {"host": "192.0.2.10", "port": 6053})
        self.assertEqual(flows.aborted, ["own"])
        self.assertEqual(self.problems()["failures"][0]["mac"], MAC)

    async def test_device_that_does_not_answer_at_its_address_waits_and_is_retried(self):
        flows = Flows()
        policy = self.policy(Hass(flows), [{"mac": MAC, "host": "192.0.2.99"}], {MAC: "key"})
        await policy.reconcile()
        self.assertEqual(flows.aborted, ["own"])
        self.issues.async_create_issue.assert_not_called()
        self.issues.async_delete_issue.assert_called_once()
        self.assertIsNotNone(policy.retry_timer.task)

    async def test_reauth_gets_the_declared_key_and_actions_follow_the_declaration(self):
        entry = SimpleNamespace(domain="esphome", entry_id="entry-1", unique_id=MAC, source="user", data={})
        reauth = {"type": "form", "flow_id": "reauth", "step_id": "reauth_confirm", "context": {"source": "reauth", "entry_id": "entry-1"}}
        flows, options = Flows([reauth], steps=("reauth_confirm",)), Options(False)
        await self.policy(Hass(flows, entry, options), [{"mac": MAC, "allow_actions": True}], {MAC: "new"}).reconcile()
        self.assertEqual(flows.answers, [{"noise_psk": "new"}])
        self.assertEqual(options.saved, {"allow_service_calls": True, "subscribe_logs": False})
        self.issues.async_delete_issue.assert_called_once()

    async def test_new_miio_device_is_added_manually_with_its_token(self):
        flows = Flows(steps=("cloud", "manual"))
        device = {"mac": MAC, "host": "192.0.2.20"}
        await self.policy(Hass(flows), [device], {MAC: "token"}, "xiaomi_miio").reconcile()
        self.assertEqual(flows.answers, [{"manual": True}, {"host": "192.0.2.20", "token": "token"}])
        self.issues.async_delete_issue.assert_called_once()

    async def test_device_without_its_required_secret_is_reported_and_not_connected(self):
        flows = Flows(steps=("cloud", "manual"))
        await self.policy(Hass(flows), [{"mac": MAC, "host": "192.0.2.20"}], {}, "xiaomi_miio").reconcile()
        self.assertEqual(flows.answers, [])
        self.assertEqual(self.problems()["failures"][0]["error"], "No token in the credentials file.")
        entry = SimpleNamespace(domain="esphome", entry_id="entry-1", unique_id=MAC, source="user", data={"noise_psk": "invented"})
        await self.policy(Hass(Flows(), entry), [{"mac": MAC}], {}).reconcile()
        self.assertEqual(self.problems()["failures"][0]["error"], "No encryption key in the credentials file.")

    async def test_miio_device_is_reconfigured_only_when_host_or_token_differs(self):
        device = {"mac": MAC, "host": "192.0.2.20"}
        for data, answers in (({"host": "192.0.2.20", "token": "token"}, []), ({"host": "192.0.2.21", "token": "token"}, [device | {"token": "token"}])):
            with self.subTest(data=data):
                flows = Flows(steps=("reconfigure",))
                entry = SimpleNamespace(domain="xiaomi_miio", entry_id="entry-1", unique_id=MAC, source="user", data=data)
                await self.policy(Hass(flows, entry, domain="xiaomi_miio"), [device], {MAC: "token"}, "xiaomi_miio").reconcile()
                self.assertEqual(flows.answers, [{"host": a["host"], "token": a["token"]} for a in answers])

    async def test_generic_device_confirms_discovery_in_any_case_and_reports_the_rest(self):
        upper = MAC.upper()
        empty = SimpleNamespace(schema={})
        found = {"type": "form", "flow_id": "found", "step_id": "bluetooth_confirm", "data_schema": empty, "context": {"unique_id": upper}}
        flows = Flows([found], steps=("bluetooth_confirm",))
        await self.policy(Hass(flows), [{"mac": upper}], {}, "bthome").reconcile()
        self.assertEqual(flows.answers, [{}])
        self.issues.async_delete_issue.assert_called_once()
        await self.policy(Hass(Flows()), [{"mac": MAC}], {}, "unknown").reconcile()
        self.assertEqual(self.problems()["failures"][0]["error"], "No such integration.")
        ignored = SimpleNamespace(domain="bthome", entry_id="entry-1", unique_id=upper, source="ignore", data={})
        await self.policy(Hass(Flows(), ignored, domain="bthome"), [{"mac": MAC}], {}, "bthome").reconcile()
        self.assertEqual(self.problems()["failures"][0]["error"], "Ignored in HA.")

    async def test_generic_device_stops_at_a_form_that_needs_input(self):
        asks = SimpleNamespace(schema={"bindkey": str})
        found = {"type": "form", "flow_id": "found", "step_id": "get_encryption_key", "data_schema": asks, "context": {"unique_id": MAC}}
        flows = Flows([found])
        await self.policy(Hass(flows), [{"mac": MAC}], {}, "bthome").reconcile()
        self.assertEqual((flows.answers, flows.aborted), ([], []))
        self.assertIn("get_encryption_key", self.problems()["failures"][0]["error"])

    def test_device_contract_accepts_each_integration_and_rejects_the_rest(self):
        devices, _ = load(Mock())
        esphome = {"mac": MAC, "host": "192.0.2.10", "port": 6053, "allow_actions": True}
        miio = {"mac": MAC, "host": "192.0.2.20"}
        decoded = devices.decode_devices(json.dumps({"esphome": [esphome], "xiaomi_miio": [miio], "bthome": [{"mac": MAC.upper()}]}))
        self.assertEqual(decoded["bthome"], [{"mac": MAC}])
        for document in (
            {"esphome": [esphome, dict(esphome, mac=MAC.upper())]},
            {"bthome": [{"mac": MAC, "name": "thermometer"}]},
            {"Bad-Name": [{"mac": MAC}]},
            {"esphome": [esphome, dict(esphome, host="192.0.2.11")]},
            {"esphome": [dict(esphome, port=70000)]},
            {"esphome": [dict(esphome, key="secret")]},
            {"esphome": [dict(esphome, allow_actions="yes")]},
            {"xiaomi_miio": [{"mac": MAC}]},
            {"xiaomi_miio": [dict(miio, token="secret")]},
            {"esphome": {}},
        ):
            with self.subTest(document=document), self.assertRaises(ValueError):
                devices.decode_devices(json.dumps(document))


if __name__ == "__main__":
    unittest.main()
