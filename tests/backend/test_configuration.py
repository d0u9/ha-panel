"""Exercise retries and configuration flows with invented HA data."""

import asyncio
import unittest
from unittest.mock import AsyncMock, Mock

from test_devices import InvalidData, load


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
