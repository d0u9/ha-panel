"""Exercise retries, configuration flows and native YAML documents with invented HA data."""

import asyncio
from pathlib import Path
from types import SimpleNamespace
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import AsyncMock, Mock

from test_devices import Hass, InvalidData, load
from test_store import PanelStore


class PendingRetryTest(unittest.IsolatedAsyncioTestCase):
    async def test_failure_schedules_once_and_success_cancels(self):
        module, _ = load(Mock(), "retry")
        retry = AsyncMock()
        timer = module.PendingRetry(60, retry)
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
        timer = module.PendingRetry(0, retry)
        retry.side_effect = lambda: timer.update(True)
        timer.update(True)
        first = timer.task
        await first
        retry.assert_awaited_once_with()
        self.assertIsNot(timer.task, first)
        timer.update(False)
        self.assertIsNone(timer.task)


class ConfigurationTest(unittest.IsolatedAsyncioTestCase):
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
            policy = native.NativeYamlPolicy(home_class(hass), store, "automations", 60)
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
