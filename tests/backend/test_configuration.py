"""Exercise configuration reconciliation and exports with invented HA data."""

import json
from datetime import timedelta
from pathlib import Path
from types import SimpleNamespace
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import AsyncMock, Mock

from test_devices import Hass, InvalidData, MAC, load
from test_store import PanelStore


def schema(fields):
    return SimpleNamespace(schema=fields)


# Like HA's MQTT broker form: TLS and client settings sit in a required section, with two required choices.
OTHER = schema({"client_id": None, "keepalive": None, "set_client_cert": None, "set_ca_cert": None, "transport": None})
BROKER_FORM = schema({"broker": None, "port": None, "protocol": None, "username": None, "password": None,
                      "other_settings": SimpleNamespace(schema=OTHER)})


class BrokerFlow:
    def __init__(self, entries):
        self.entries = entries
        self.context = None
        self.answers = []

    async def async_init(self, domain, context):
        self.context = context
        return {"type": "form", "flow_id": "example", "step_id": "broker", "data_schema": BROKER_FORM}

    async def async_configure(self, flow_id, answer):
        self.answers.append(answer)
        other = answer.get("other_settings")
        if other is None or not {"set_client_cert", "set_ca_cert"} <= other.keys():
            raise InvalidData("required key not provided at 'other_settings'")
        data = {key: value for key, value in answer.items() if key != "other_settings"}
        data |= {key: value for key, value in other.items() if not key.startswith("set_")}
        entry = SimpleNamespace(entry_id="example", data=data, options={}, state="loaded")
        self.entries[:] = [entry]
        if self.context["source"] == "reconfigure":
            return {"type": "abort", "reason": "reconfigure_successful"}
        return {"type": "create_entry"}


class PendingRetryTest(unittest.IsolatedAsyncioTestCase):
    async def test_failure_schedules_once_and_success_cancels(self):
        module = load(Mock(), "retry")
        hass = Mock()
        retry = AsyncMock()
        timer = module.PendingRetry(hass, retry)
        timer.update(False)
        module.async_call_later.assert_not_called()
        timer.update(True)
        cancel = module.async_call_later.return_value
        module.async_call_later.assert_called_once_with(hass, timedelta(minutes=1), timer.run)
        timer.update(True)
        module.async_call_later.assert_called_once()
        timer.update(False)
        cancel.assert_called_once_with()
        self.assertIsNone(timer.cancel)
        retry.assert_not_awaited()

    async def test_fired_retry_can_schedule_another_attempt(self):
        module = load(Mock(), "retry")
        first_cancel, second_cancel = Mock(), Mock()
        module.async_call_later.side_effect = [first_cancel, second_cancel]
        retry = AsyncMock()
        timer = module.PendingRetry(Mock(), retry)
        retry.side_effect = lambda: timer.update(True)
        timer.update(True)
        await timer.run(None)
        retry.assert_awaited_once_with()
        first_cancel.assert_not_called()
        self.assertIs(timer.cancel, second_cancel)
        timer.update(False)
        second_cancel.assert_called_once_with()
        self.assertIsNone(timer.cancel)


class ConfigurationTest(unittest.IsolatedAsyncioTestCase):
    async def test_mqtt_add_reconfigure_skip_and_export_without_secrets(self):
        adapter = load(Mock(), "mqtt_adapter").Mqtt()
        entries = []
        flow = BrokerFlow(entries)
        hass = SimpleNamespace(config_entries=SimpleNamespace(flow=flow, async_entries=lambda _: entries))
        declaration = {"steps": {"broker": {"broker": "example.invalid", "port": 1883}}, "secrets": ["password"]}
        credentials = {"mqtt": {"password": "invented-secret"}}
        self.assertEqual(await adapter.apply(hass, declaration, credentials), "")
        self.assertEqual(flow.context, {"source": "user"})
        self.assertEqual(flow.answers[0]["other_settings"], {"set_client_cert": False, "set_ca_cert": "off"})
        self.assertEqual(adapter.export(entries[0]), declaration)
        self.assertEqual(await adapter.apply(hass, declaration, credentials), "")
        self.assertEqual(len(flow.answers), 1)
        declaration["steps"]["broker"]["port"] = 1884
        self.assertEqual(await adapter.apply(hass, declaration, credentials), "")
        self.assertEqual(flow.context, {"source": "reconfigure", "entry_id": "example"})

    async def test_rejected_form_is_a_failure_and_drops_own_flow(self):
        flows = load(Mock(), "flows")

        class Rejecting:
            aborted = []

            async def async_configure(self, flow_id, answer):
                raise InvalidData("required key not provided")

            def async_abort(self, flow_id):
                self.aborted.append(flow_id)

        manager = Rejecting()
        form = {"type": "form", "flow_id": "own", "step_id": "broker"}
        problem = await flows.drive(None, form, lambda _: {}, own=True, done=(), manager=manager)
        self.assertIn("Rejected at broker", problem)
        self.assertEqual(manager.aborted, ["own"])

    async def test_missing_mqtt_password_reports_failure(self):
        issues = Mock()
        integrations = load(issues, "integrations")
        hass = Hass(None)
        declaration = {"mqtt": {"steps": {"broker": {"broker": "example.invalid"}}, "secrets": ["password"]}}
        store = SimpleNamespace(read=lambda *_: (json.dumps(declaration).encode(), "", ""),
                                prepare_pending=lambda _: "revision", statuses=lambda: {})
        policy = integrations.IntegrationPolicy(hass, Mock(), store, None, True)
        await policy.reconcile()
        details = json.loads(issues.async_create_issue.call_args.kwargs["translation_placeholders"]["details"])
        self.assertEqual(details["failures"][0]["integration"], "mqtt")
        self.assertIn("credentials", details["failures"][0]["error"])
        self.assertIsNotNone(policy.retry_timer.cancel)

    async def test_native_yaml_reload_waits_for_service_then_acknowledges(self):
        issues = Mock()
        native = load(issues, "native_yaml")
        with TemporaryDirectory() as folder:
            base = Path(folder).resolve()
            hass = Hass(None)
            hass.config = SimpleNamespace(path=lambda filename: str(base / filename))
            hass.services = SimpleNamespace(has_service=Mock(return_value=False), async_call=AsyncMock())
            store = PanelStore(base / "data", native.sections(hass))
            desired = base / "desired" / "automations"
            desired.mkdir(parents=True)
            (desired / "automations.yaml").write_bytes(b"[]")
            store.apply_desired(desired.parent)
            policy = native.NativeYamlPolicy(hass, store, "automations", True)
            await policy.reconcile()
            issues.async_create_issue.assert_not_called()
            hass.services.async_call.assert_not_called()
            self.assertTrue(store.pending("automations"))
            hass.services.has_service.return_value = True
            await policy.service_registered(SimpleNamespace(data={"domain": "automation", "service": "reload"}))
            hass.services.async_call.assert_awaited_once_with("automation", "reload", {}, blocking=True)
            self.assertIsNone(store.pending("automations"))

    async def test_esphome_export_declares_live_required_key(self):
        devices = load(Mock())
        entry = SimpleNamespace(unique_id=MAC, data={"noise_psk": "invented-key"})
        hass = Hass(None, entry)
        definition = devices.definition(hass)
        content = json.dumps({"esphome": [{"mac": MAC}]}).encode()
        exported = definition.export_document(content)
        self.assertTrue(json.loads(exported)["esphome"][0]["encrypted"])
        self.assertEqual(definition.required_secrets(content), [f"esphome/{MAC}"])
        self.assertNotIn(b"invented-key", exported)
