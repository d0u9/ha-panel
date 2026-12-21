"""Exercise ESPHome reconciliation against invented HA config and options flows."""

import importlib.util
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


def load(issues):
    modules = {
        "test_ha_panel": module("test_ha_panel", __path__=[str(ROOT)]),
        "homeassistant": module("homeassistant"),
        "homeassistant.config_entries": module(
            "ce", EVENT_FLOW_DISCOVERED="discovered", SIGNAL_CONFIG_ENTRY_CHANGED="changed", SOURCE_REAUTH="reauth", SOURCE_USER="user"
        ),
        "homeassistant.const": module("c", EVENT_HOMEASSISTANT_STARTED="started"),
        "homeassistant.exceptions": module("e", HomeAssistantError=RuntimeError),
        "homeassistant.helpers": module("homeassistant.helpers", issue_registry=issues),
        "homeassistant.helpers.dispatcher": module("d", async_dispatcher_connect=Mock()),
    }
    spec = importlib.util.spec_from_file_location("test_ha_panel.esphome_policy", ROOT / "esphome_policy.py")
    result = importlib.util.module_from_spec(spec)
    with patch.dict(sys.modules, modules):
        spec.loader.exec_module(result)
    return result.EsphomePolicy


class Flows:
    """Each flow walks its declared steps; a step answered with the wrong key shows an error."""

    def __init__(self, progress=(), steps=("user", "encryption_key")):
        self.progress, self.steps, self.answers, self.aborted = list(progress), list(steps), [], []

    def async_progress_by_handler(self, _handler, match_context):
        return [flow for flow in self.progress if match_context.items() <= flow["context"].items()]

    async def async_init(self, _handler, context):
        return {"type": "form", "flow_id": "own", "step_id": self.steps[0], "context": context}

    async def async_configure(self, flow_id, answer):
        self.answers.append(answer)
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
    def __init__(self, flows, entry=None, options=None):
        self.bus = SimpleNamespace(async_listen=Mock())
        self.config_entries = SimpleNamespace(
            flow=flows, options=options or Options(False), async_entry_for_domain_unique_id=lambda _domain, mac: entry if mac == MAC else None
        )

    async def async_add_executor_job(self, job, *args):
        return job(*args)


class EsphomePolicyTest(unittest.IsolatedAsyncioTestCase):
    def policy(self, hass, devices, keys):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        credentials = Path(folder.name, "credentials.json")
        credentials.write_text(json.dumps({"esphome": keys}))
        store = SimpleNamespace(read=lambda *args: (json.dumps({"devices": devices}).encode(), "", ""))
        self.issues = Mock()
        return load(self.issues)(hass, store, Mock(), str(credentials))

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
        self.assertEqual(self.problems(), {"missing": [MAC]})

    async def test_own_flow_that_cannot_finish_is_dropped_and_reported(self):
        flows = Flows()
        await self.policy(Hass(flows), [{"mac": MAC, "host": "192.0.2.10"}], {MAC: "wrong"}).reconcile()
        self.assertEqual(flows.answers[0], {"host": "192.0.2.10", "port": 6053})
        self.assertEqual(flows.aborted, ["own"])
        self.assertEqual(self.problems()["failures"][0]["mac"], MAC)

    async def test_reauth_gets_the_declared_key_and_actions_follow_the_declaration(self):
        entry = SimpleNamespace(entry_id="entry-1", unique_id=MAC)
        reauth = {"type": "form", "flow_id": "reauth", "step_id": "reauth_confirm", "context": {"source": "reauth", "entry_id": "entry-1"}}
        flows, options = Flows([reauth], steps=("reauth_confirm",)), Options(False)
        await self.policy(Hass(flows, entry, options), [{"mac": MAC, "allow_actions": True}], {MAC: "new"}).reconcile()
        self.assertEqual(flows.answers, [{"noise_psk": "new"}])
        self.assertEqual(options.saved, {"allow_service_calls": True, "subscribe_logs": False})
        self.issues.async_delete_issue.assert_called_once()


if __name__ == "__main__":
    unittest.main()
