"""Exercise configuration reconciliation and exports with invented HA data."""

import asyncio
import json
from pathlib import Path
from types import SimpleNamespace
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import AsyncMock, Mock, patch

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
        module, _ = load(Mock(), "retry")
        retry = AsyncMock()
        timer = module.PendingRetry(retry)
        timer.update(False)
        self.assertIsNone(timer.task)
        timer.update(True)
        task = timer.task
        timer.update(True)
        self.assertIs(timer.task, task)
        timer.update(False)
        await asyncio.wait([task])
        self.assertTrue(task.cancelled())
        self.assertIsNone(timer.task)
        retry.assert_not_awaited()

    async def test_fired_retry_can_schedule_another_attempt(self):
        module, _ = load(Mock(), "retry")
        retry = AsyncMock()
        timer = module.PendingRetry(retry)
        retry.side_effect = lambda: timer.update(True)
        with patch.object(module, "DELAY_SECONDS", 0):
            timer.update(True)
            first = timer.task
            await first
        retry.assert_awaited_once_with()
        self.assertIsNot(timer.task, first)
        timer.update(False)
        self.assertIsNone(timer.task)


class ConfigurationTest(unittest.IsolatedAsyncioTestCase):
    async def test_mqtt_add_reconfigure_skip_and_export_without_secrets(self):
        module, home_class = load(Mock(), "mqtt_adapter")
        adapter = module.Mqtt()
        entries = []
        flow = BrokerFlow(entries)
        hass = SimpleNamespace(config_entries=SimpleNamespace(flow=flow, async_entries=lambda _: entries))
        declaration = {"steps": {"broker": {"broker": "example.invalid", "port": 1883}}, "secrets": ["password"]}
        credentials = {"mqtt": {"password": "invented-secret"}}
        home = home_class(hass)

        async def apply():
            return (await home.ensure(adapter.wanted(declaration, credentials["mqtt"]))).state

        self.assertEqual(home.current(adapter.kind), [])
        self.assertEqual(await apply(), "applied")
        self.assertEqual(flow.context, {"source": "user"})
        self.assertEqual(flow.answers[0]["other_settings"], {"set_client_cert": False, "set_ca_cert": "off"})
        self.assertEqual(adapter.export(*home.current(adapter.kind)), declaration)
        self.assertEqual(await apply(), "applied")
        self.assertEqual(len(flow.answers), 1)
        declaration["steps"]["broker"]["port"] = 1884
        self.assertEqual(await apply(), "applied")
        self.assertEqual(flow.context, {"source": "reconfigure", "entry_id": "example"})

    async def test_rejected_form_is_a_failure_and_drops_own_flow(self):
        flows, _ = load(Mock(), "ha.flows")

        class Rejecting:
            aborted = []

            async def async_configure(self, flow_id, answer):
                raise InvalidData("required key not provided")

            def async_abort(self, flow_id):
                self.aborted.append(flow_id)

        manager = Rejecting()
        form = {"type": "form", "flow_id": "own", "step_id": "broker"}
        outcome = await flows.drive(None, form, lambda _: {}, own=True, done=(), manager=manager)
        self.assertEqual(outcome.state, "failed")
        self.assertIn("Rejected at broker", outcome.reason)
        self.assertEqual(manager.aborted, ["own"])

    async def test_missing_mqtt_password_reports_failure(self):
        issues = Mock()
        integrations, home = load(issues, "integrations")
        hass = Hass(None)
        declaration = {"mqtt": {"steps": {"broker": {"broker": "example.invalid"}}, "secrets": ["password"]}}
        store = SimpleNamespace(read=lambda *_: (json.dumps(declaration).encode(), "", ""),
                                prepare_pending=lambda _: "revision", statuses=lambda: {})
        policy = integrations.IntegrationPolicy(home(hass), store, Mock(), None, True)
        self.addCleanup(policy.retry_timer.update, False)
        await policy.reconcile()
        details = json.loads(issues.async_create_issue.call_args.kwargs["translation_placeholders"]["details"])
        self.assertEqual(details["failures"][0]["integration"], "mqtt")
        self.assertIn("credentials", details["failures"][0]["error"])
        self.assertIsNotNone(policy.retry_timer.task)

    async def test_unreadable_credentials_are_reported_and_retried_by_the_next_run(self):
        issues = Mock()
        devices, home = load(issues)
        store = SimpleNamespace(read=lambda *_: (b"{}", "", ""))
        with TemporaryDirectory() as folder:
            # A directory cannot be read as a file, also not by root.
            policy = devices.DevicePolicy(home(Hass(None)), store, Mock(), folder)
            await policy.reconcile()
            details = issues.async_create_issue.call_args.kwargs["translation_placeholders"]["details"]
            self.assertIn("cannot be read: IsADirectoryError", details)
            self.assertNotIn(folder, details)
            policy.credentials = None
            await policy.reconcile()
            issues.async_delete_issue.assert_called()

    async def test_edited_broker_is_kept_and_exported_until_the_section_is_saved(self):
        integrations, home = load(Mock(), "integrations")
        data = {"broker": "example.invalid", "port": 1999, "password": "invented-secret"}
        entries = [SimpleNamespace(entry_id="example", data=data, options={}, state="loaded")]
        flow = BrokerFlow(entries)
        hass = SimpleNamespace(config_entries=SimpleNamespace(flow=flow, async_entries=lambda _: entries))
        declaration = {"mqtt": {"steps": {"broker": {"broker": "example.invalid", "port": 1884}}, "secrets": ["password"]}}
        store = SimpleNamespace(read=lambda *_: (json.dumps(declaration).encode(), "", ""), complete=Mock(),
                                prepare_pending=lambda _: None, statuses=lambda: {})
        with TemporaryDirectory() as folder:
            credentials = Path(folder, "credentials.json")
            credentials.write_text(json.dumps({"mqtt": {"password": "invented-secret"}}))
            policy = integrations.IntegrationPolicy(home(hass), store, Mock(), str(credentials), False)
            await policy.edited()
            self.assertEqual(flow.answers, [])
            exported = integrations.definition(home(hass)).project_actual(json.dumps(declaration).encode())
            self.assertEqual(json.loads(exported)["mqtt"]["steps"]["broker"]["port"], 1999)
            self.assertNotIn(b"invented-secret", exported)
            await policy.reconcile()
            self.assertEqual(entries[0].data["port"], 1884)
        entries[0].data["invented_field"] = 1
        with self.assertRaises(ValueError):
            integrations.definition(home(hass)).project_actual(b"{}")

    async def test_native_yaml_reload_waits_for_service_then_acknowledges(self):
        issues = Mock()
        native, home_class = load(issues, "native_yaml")
        with TemporaryDirectory() as folder:
            base = Path(folder).resolve()
            hass = Hass(None)
            hass.config = SimpleNamespace(path=lambda filename: str(base / filename))
            hass.services = SimpleNamespace(has_service=Mock(return_value=False), async_call=AsyncMock())
            store = PanelStore(base / "data", native.sections(home_class(hass)))
            desired = base / "desired" / "automations"
            desired.mkdir(parents=True)
            (desired / "automations.yaml").write_bytes(b"[]")
            store.apply_desired(desired.parent)
            policy = native.NativeYamlPolicy(home_class(hass), store, "automations")
            policy.register()
            registered = dict(call.args for call in hass.bus.async_listen.call_args_list)["service_registered"]
            await policy.reconcile()
            issues.async_create_issue.assert_not_called()
            hass.services.async_call.assert_not_called()
            self.assertTrue(store.pending("automations"))
            hass.services.has_service.return_value = True
            await registered(SimpleNamespace(data={"domain": "automation", "service": "reload"}))
            hass.services.async_call.assert_awaited_once_with("automation", "reload", {}, blocking=True)
            self.assertIsNone(store.pending("automations"))
            (base / "data" / ".applied-desired.json").write_text('{"automations": "0123"}')
            await policy.reconcile()
            self.assertIn("unsupported format", issues.async_create_issue.call_args.kwargs["translation_placeholders"]["details"])

    async def test_esphome_export_declares_live_required_key(self):
        devices, home = load(Mock())
        entry = SimpleNamespace(domain="esphome", unique_id=MAC, data={"noise_psk": "invented-key"})
        hass = Hass(None, entry)
        definition = devices.definition(home(hass))
        content = json.dumps({"esphome": [{"mac": MAC}]}).encode()
        exported = definition.export_document(content)
        self.assertTrue(json.loads(exported)["esphome"][0]["encrypted"])
        self.assertEqual(definition.required_secrets(content), [f"esphome/{MAC}"])
        self.assertNotIn(b"invented-key", exported)
