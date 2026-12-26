"""Switch invented entities for invented users, from the panel's message to Home Assistant's action."""

import importlib
from pathlib import Path
import sys
from types import SimpleNamespace
import unittest
from unittest.mock import AsyncMock, Mock, patch

from support import module

ROOT = Path(__file__).resolve().parents[2] / "integration/ha_panel"
TURN_ON, TURN_OFF = 32, 16


def action(domain, *features):
    return {"target": {"entity": [{"domain": [domain], **({"supported_features": list(features)} if features else {})}]}}


# As Home Assistant loads the declarations of its integrations.
DECLARED = {
    "switch": {"turn_on": action("switch"), "turn_off": action("switch")},
    "fan": {"turn_on": action("fan", TURN_ON), "turn_off": action("fan", TURN_OFF)},
    "scene": {"turn_on": action("scene")},
    "automation": {"turn_on": action("automation"), "turn_off": action("automation")},
    "script": {"turn_on": action("script"), "turn_off": action("script")},
    "climate": {"turn_on": action("climate"), "turn_off": action("climate")},
    # Added after this release was made.
    "invented": {"turn_on": action("invented"), "turn_off": action("invented")},
    "untargeted": {"turn_on": {}, "turn_off": {}},
}
STATES = {
    "switch.example_plug": "off", "switch.example_other": "off", "fan.example_full": "off", "fan.example_speed_only": "on", "scene.example": "unknown",
    "automation.example": "on", "script.example": "off", "climate.example": "off", "invented.example": "on", "untargeted.example": "on", "sensor.example_temperature": "21",
}
FEATURES = {"fan.example_full": TURN_ON | TURN_OFF | 1, "fan.example_speed_only": TURN_ON}


def state(entity_id):
    features = FEATURES.get(entity_id)
    return SimpleNamespace(domain=entity_id.partition(".")[0], state=STATES[entity_id], attributes={} if features is None else {"supported_features": features})


def user(*allowed):
    return SimpleNamespace(permissions=SimpleNamespace(check_entity=lambda entity_id, permission: permission == "control" and entity_id in allowed))


class ControlsTest(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.websocket = Mock(require_admin=lambda command: ("admin", command), websocket_command=lambda _schema: lambda command: command, async_response=lambda command: command)
        frame = {name: module(name) for name in ("homeassistant", "homeassistant.auth", "homeassistant.auth.permissions", "homeassistant.helpers")}
        modules = frame | {
            "controls_ha_panel": module("controls_ha_panel", __path__=[str(ROOT)]),
            "aiohttp": module("aiohttp", web=Mock()),
            "voluptuous": module("voluptuous", Required=lambda name: name),
            "homeassistant.components": module("homeassistant.components", frontend=Mock(), panel_custom=Mock(), websocket_api=self.websocket),
            "homeassistant.components.http": module("http", KEY_HASS_USER="user", HomeAssistantView=Mock, StaticPathConfig=Mock()),
            "homeassistant.auth.permissions.const": module("const", POLICY_CONTROL="control"),
            "homeassistant.core": module("core", Context=lambda user_id: ("context", user_id), callback=lambda command: command),
            "homeassistant.helpers.service": module("service", async_get_all_descriptions=AsyncMock(return_value=DECLARED)),
        }
        with patch.dict(sys.modules, modules):
            self.switches, self.serve, self.controls, self.wanted, self.serving = (
                importlib.import_module(f"controls_ha_panel.{name}") for name in ("ha.switches", "ha.serve", "controls", "wanted", "serving"))
        for name in [name for name in sys.modules if name.startswith("controls_ha_panel")]:
            del sys.modules[name]
        users = {"alice": user(*STATES), "bob": user()}
        self.hass = SimpleNamespace(
            auth=SimpleNamespace(async_get_user=AsyncMock(side_effect=users.get)),
            states=SimpleNamespace(get=lambda entity_id: state(entity_id) if entity_id in STATES else None),
            services=SimpleNamespace(async_call=AsyncMock()))

    async def switch(self, entity_id, on, user_id="alice"):
        return await self.switches.ensure_switched(self.hass, self.wanted.Switched(entity_id, on, user_id))

    async def test_offers_a_switch_where_home_assistant_declares_both_actions(self):
        found = await self.switches.switchable(self.hass, "alice", [*STATES, "switch.example_missing"])
        self.assertEqual(found, ["switch.example_plug", "switch.example_other", "fan.example_full", "automation.example", "invented.example"])

    async def test_offers_nothing_to_a_user_who_may_not_control_it(self):
        for user_id in ("bob", "unknown"):
            self.assertEqual(await self.switches.switchable(self.hass, user_id, [*STATES]), [])

    async def test_switches_as_the_user_and_only_when_it_differs(self):
        self.assertIsNone(await self.switch("switch.example_plug", True))
        self.hass.services.async_call.assert_awaited_once_with(
            "switch", "turn_on", {"entity_id": "switch.example_plug"}, blocking=True, context=("context", "alice"))
        self.assertIsNone(await self.switch("switch.example_plug", False))
        self.assertEqual(self.hass.services.async_call.await_count, 1)

    async def test_refuses_what_it_does_not_offer(self):
        for entity_id, user_id in (("script.example", "alice"), ("switch.example_missing", "alice"), ("switch.example_plug", "bob")):
            self.assertEqual((await self.switch(entity_id, True, user_id)).state, self.wanted.FAILED)
        self.hass.services.async_call.assert_not_awaited()

    async def test_messages_reach_users_who_are_no_administrators_with_the_caller(self):
        home = SimpleNamespace(
            switchable=AsyncMock(return_value=["switch.example_plug"]),
            ensure=AsyncMock(side_effect=[self.wanted.Outcome(self.wanted.APPLIED), self.wanted.Outcome(self.wanted.FAILED, "Example reason.")]))
        for offer in self.controls.Controls(home).offers():
            self.serve.serve(self.hass, offer)
        ask, switch = (call.args[1] for call in self.websocket.async_register_command.call_args_list)
        connection = Mock(user=SimpleNamespace(id="bob", is_admin=False))
        await ask(None, connection, {"id": 1, "entity_ids": ["switch.example_plug"]})
        home.switchable.assert_awaited_once_with("bob", ["switch.example_plug"])
        connection.send_result.assert_called_once_with(1, ["switch.example_plug"])
        for number in (2, 3):
            await switch(None, connection, {"id": number, "entity_id": "switch.example_plug", "on": True})
        home.ensure.assert_awaited_with(self.wanted.Switched("switch.example_plug", True, "bob"))
        connection.send_result.assert_called_with(2, None)
        connection.send_error.assert_called_once_with(3, "not_switched", "Example reason.")

    async def test_a_message_is_for_administrators_unless_it_says_otherwise(self):
        self.serve.serve(self.hass, self.serving.Message("ha_panel/example", AsyncMock()))
        self.assertEqual(self.websocket.async_register_command.call_args.args[1][0], "admin")


if __name__ == "__main__":
    unittest.main()
