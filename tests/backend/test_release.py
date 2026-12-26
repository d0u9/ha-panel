"""Verify what an administrator is told of the home's release, and when Repairs shows it."""

import importlib
from pathlib import Path
import sys
from types import SimpleNamespace
import unittest
from unittest.mock import AsyncMock, MagicMock, Mock, patch

from support import UTIL, module

ROOT = Path(__file__).resolve().parents[2] / "integration/ha_panel"
KINDS = ("accounts", "connections", "documents", "entities", "matter", "mqtt", "onboarding", "proxy", "registries", "serve", "switches")


class ConfirmRepairFlow:
    """Home Assistant's own flow: one confirmation, which ends it."""

    async def async_step_confirm(self, user_input=None):
        return {"type": "form"} if user_input is None else {"type": "create_entry"}

    def async_abort(self, reason, **shown):
        return {"type": "abort", "reason": reason} | shown

    def async_show_form(self, step_id, **shown):
        return {"type": "form", "step_id": step_id} | shown

    def async_create_entry(self, data):
        return {"type": "create_entry"}


def load(version="2026.12.9"):
    issues, later = MagicMock(), Mock()
    modules = {f"release_ha_panel.ha.{name}": Mock(KINDS={}) for name in KINDS} | {
        "release_ha_panel": module("release_ha_panel", __path__=[str(ROOT)]),
        "homeassistant": module("homeassistant"),
        "homeassistant.components": module("homeassistant.components"),
        "homeassistant.components.repairs": module("r", ConfirmRepairFlow=ConfirmRepairFlow),
        "homeassistant.const": module("c", __version__=version, EVENT_HOMEASSISTANT_STARTED="started", EVENT_HOMEASSISTANT_CLOSE="close"),
        "homeassistant.core": module("homeassistant.core", CoreState=SimpleNamespace(running="running")),
        "homeassistant.exceptions": module("e", HomeAssistantError=RuntimeError),
        "homeassistant.helpers": module("homeassistant.helpers", issue_registry=issues),
        "homeassistant.helpers.event": module("ev", async_call_later=later),
        "homeassistant.util": UTIL,
    }
    with patch.dict(sys.modules, modules):
        home = importlib.import_module("release_ha_panel.ha.home").Home
        return SimpleNamespace(home=home, repairs=importlib.import_module("release_ha_panel.repairs"), issues=issues, later=later)


class Hass:
    def __init__(self, state="running"):
        self.state, self.bus, self.data = state, SimpleNamespace(async_listen=Mock()), {"ha_panel": {"report_seconds": 5}}

    async def async_add_executor_job(self, job):
        return job()


class ReleaseTest(unittest.IsolatedAsyncioTestCase):
    async def report(self, version, paused):
        layer = load(version)
        home = layer.home(Hass())
        home.report_release(await home.release(), paused, None)
        raised = {call.args[2]: call.kwargs for call in layer.issues.async_create_issue.call_args_list}
        return raised, {call.args[2] for call in layer.issues.async_delete_issue.call_args_list}

    async def test_a_tested_release_clears_every_warning(self):
        self.assertEqual(await self.report("2026.12.9", False), ({}, {"untested_version", "paused_version"}))

    async def test_an_untested_release_warns_and_only_a_pause_can_be_ended(self):
        for paused, issue in ((False, "untested_version"), (True, "paused_version")):
            raised, cleared = await self.report("2099.1.0b1", paused)
            self.assertEqual((list(raised), raised[issue]["is_fixable"], len(cleared)), ([issue], paused, 1))
            self.assertEqual(raised[issue]["translation_placeholders"]["version"], "2099.1.0b1")

    async def test_issues_wait_until_automations_listen(self):
        layer, hass = load(), Hass("starting")
        home = layer.home(hass)
        home.report("registry", [{"error": "First"}])
        home.report("registry", [{"error": "Last"}])
        home.report("accounts", [{"error": "Gone"}])
        home.report("accounts", [])
        layer.issues.async_create_issue.assert_not_called()
        (event, started), = [call.args for call in hass.bus.async_listen.call_args_list]
        self.assertEqual(event, "started")
        await started(None)
        layer.issues.async_create_issue.assert_not_called()
        (_, seconds, show), = [call.args for call in layer.later.call_args_list]
        self.assertEqual(seconds, 5)
        await show(None)
        created, = layer.issues.async_create_issue.call_args_list
        self.assertIn("Last", created.kwargs["translation_placeholders"]["details"])
        layer.issues.async_delete_issue.assert_called_once()
        home.report("devices", [{"error": "Later"}])
        self.assertEqual(layer.issues.async_create_issue.call_count, 2)

    async def test_the_fix_accepts_only_when_it_is_submitted_and_saved(self):
        layer, hass, accept = load(), Hass(), AsyncMock(side_effect=[False, True])
        home = layer.home(hass)
        home.report_release(await home.release(), True, accept)
        flow = await layer.repairs.async_create_fix_flow(hass, "paused_version", None)
        flow.hass = hass
        self.assertEqual(await flow.async_step_confirm(), {"type": "form"})
        accept.assert_not_awaited()
        self.assertEqual(await flow.async_step_confirm({}), {"type": "abort", "reason": "not_saved"})
        self.assertEqual(await flow.async_step_confirm({}), {"type": "create_entry"})

    async def test_kept_copies_are_shown_to_administrators_and_deleted_after_a_second_confirmation(self):
        layer, hass = load(), Hass()
        home = layer.home(hass)
        copies = SimpleNamespace(read=AsyncMock(side_effect=[(["a", "b"], [{"item": "bob, group", "error": "admin → user"}]), (["c"], []), (["c"], []), ([], [])]), delete=AsyncMock(side_effect=["Read-only.", "", ""]))
        home.fix_conflicts(copies)
        home.report("accounts", [{"error": "Replaced."}], "conflict", fix={"section": "accounts"})
        created = layer.issues.async_create_issue.call_args.kwargs
        self.assertEqual((created["is_fixable"], created["data"]), (True, {"section": "accounts"}))
        flow = await layer.repairs.async_create_fix_flow(hass, "conflict_accounts", created["data"])
        flow.hass = hass
        shown = await flow.async_step_confirm()
        self.assertEqual(shown["description_placeholders"], {"section": "accounts", "details": "- bob, group: admin → user"})
        self.assertEqual((await flow.async_step_confirm({}))["step_id"], "delete")
        copies.delete.assert_not_awaited()
        self.assertEqual((await flow.async_step_delete({}))["description_placeholders"], {"error": "Read-only."})
        # A copy kept meanwhile is shown before the issue goes.
        self.assertEqual((await flow.async_step_delete({}))["step_id"], "confirm")
        copies.delete.assert_awaited_with("accounts", ["a", "b"])
        self.assertEqual(await flow.async_step_delete({}), {"type": "create_entry"})
        copies.delete.assert_awaited_with("accounts", ["c"])

    async def test_a_long_list_ends_with_how_many_are_left(self):
        layer = load()
        layer.home(Hass()).report("devices", [{"item": f"device-{number}", "error": "x" * 200} for number in range(9)])
        lines = layer.issues.async_create_issue.call_args.kwargs["translation_placeholders"]["details"].split("\n")
        self.assertEqual((len(lines), lines[-1]), (5, "- … +5"))


if __name__ == "__main__":
    unittest.main()
