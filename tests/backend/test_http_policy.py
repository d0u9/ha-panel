"""Exercise HTTP proxy reconciliation against an invented HA HTTP configuration store."""

from pathlib import Path
from types import SimpleNamespace
import unittest
from unittest.mock import AsyncMock, Mock

from support import ContractCase, load_panel, module

ROOT = Path(__file__).resolve().parents[2] / "integration/ha_panel"
WANTED = {"use_x_forwarded_for": True, "trusted_proxies": ["10.0.0.0/24"]}
BASE = {"server_port": 8123, "use_x_forwarded_for": False, "created_at": "t", "error": None, "error_message": None}


class HttpStore:
    def __init__(self, stable, pending=None, active="stable"):
        self.stable, self.pending, self.active_config_type, self.default = stable, pending, active, BASE

    async def async_set_pending(self, config):
        self.pending = config

    async def async_promote_pending(self):
        self.stable, self.pending, self.active_config_type = self.pending, None, "stable"


def load(http_store, issues):
    modules = {
        "test_ha_panel": module("test_ha_panel", __path__=[str(ROOT)]),
        "homeassistant": module("homeassistant"),
        "homeassistant.components": module("homeassistant.components"),
        "homeassistant.components.http": module("homeassistant.components.http"),
        "homeassistant.components.http.config": module("h", async_get_and_load_store=AsyncMock(return_value=http_store)),
        "homeassistant.const": module("c", EVENT_HOMEASSISTANT_STARTED="started"),
        "homeassistant.exceptions": module("e", HomeAssistantError=RuntimeError),
        "homeassistant.helpers": module("homeassistant.helpers", issue_registry=issues),
        # The layer also knows other kinds and serves pages; nothing here uses that.
        **{f"test_ha_panel.ha.{name}": Mock(KINDS={}) for name in ("onboarding", "accounts", "connections", "documents", "entities", "matter", "mqtt", "registries", "release", "serve")},
    }
    panel = load_panel("http_policy", modules)
    panel.accounts = modules["test_ha_panel.ha.accounts"]
    return panel


class HttpTest(ContractCase):
    section, document = "http", "http.json"

    def home(self, http_store):
        self.issues, self.http = Mock(), http_store
        self.hass = SimpleNamespace(bus=SimpleNamespace(async_listen=Mock()), services=SimpleNamespace(async_call=AsyncMock()), is_stopping=False, state="running")
        self.panel = load(http_store, self.issues)

    async def test_restarts_once_without_a_trial_to_confirm(self):
        self.home(HttpStore(dict(BASE)))
        self.declare({"proxy": WANTED})

        async def restart(*_arguments, **_options):
            # Promoted earlier, a refused restart would leave settings that look applied and are not in use.
            self.assertEqual((self.http.stable, self.http.pending), (BASE, {"server_port": 8123, **WANTED}))

        self.hass.services.async_call.side_effect = restart
        await self.start()
        self.assertEqual((self.http.stable, self.http.pending), ({"server_port": 8123, **WANTED}, None))
        self.hass.services.async_call.assert_awaited_once_with("homeassistant", "restart", blocking=True)
        self.assertEqual((self.problems(), len(self.runner.pending)), ([], 1))
        await self.start()
        self.assertEqual(self.runner.pending, [])
        # Edited in Home Assistant afterwards: kept, and no other restart.
        self.http.stable = self.http.stable | {"trusted_proxies": []}
        await self.start()
        self.assertEqual(self.http.stable["trusted_proxies"], [])
        self.hass.services.async_call.assert_awaited_once()

    async def test_a_refused_restart_is_reported_and_tried_again(self):
        self.home(HttpStore(dict(BASE)))
        self.declare({"proxy": WANTED})
        self.hass.services.async_call.side_effect = [RuntimeError("Invalid configuration."), None]
        await self.start()
        self.assertEqual((self.http.stable, self.problems()), (BASE, [{"item": "proxy", "error": "Invalid configuration."}]))
        await self.runner.attempt()
        self.assertEqual((self.http.stable["trusted_proxies"], self.http.pending), (WANTED["trusted_proxies"], None))

    async def test_a_stop_before_the_promotion_is_made_up_for_after_the_restart(self):
        self.home(HttpStore(dict(BASE), {**BASE, **WANTED}, active="pending"))
        self.declare({"proxy": WANTED})
        await self.start()
        self.assertEqual((self.http.stable["trusted_proxies"], self.http.pending, self.runner.pending), (WANTED["trusted_proxies"], None, []))
        self.hass.services.async_call.assert_not_awaited()

    async def test_a_new_home_that_restarts_for_its_first_settings_keeps_no_copy_of_an_edit(self):
        # After the restart the home has an owner; its stored settings named no proxy before.
        self.home(HttpStore({"server_port": 8123}))
        self.declare({"proxy": WANTED})
        await self.start(owner="created")
        await self.start()
        self.assertEqual((self.http.stable["trusted_proxies"], self.preserved()), (WANTED["trusted_proxies"], []))

    async def test_failed_trial_is_reported_without_a_restart_loop(self):
        self.home(HttpStore(dict(BASE), {**BASE, **WANTED, "error": "bind", "error_message": "Cannot bind."}))
        self.declare({"proxy": WANTED})
        await self.start()
        self.hass.services.async_call.assert_not_awaited()
        self.assertEqual(self.problems(), [{"item": "proxy", "error": "Cannot bind."}])
        self.assertIsNone(self.runner.retry_timer.task)

    async def test_an_empty_or_emptied_document_leaves_http_alone(self):
        self.home(HttpStore({**BASE, **WANTED}))
        for document in ({}, WANTED, {}):
            self.declare(document)
            await self.start()
        self.assertEqual((self.http.pending, self.http.stable, self.runner.pending), (None, {**BASE, **WANTED}, []))
        self.hass.services.async_call.assert_not_awaited()

    async def test_a_restart_gives_onboarding_time_but_does_not_wait_forever(self):
        self.home(HttpStore(dict(BASE)))
        self.panel.accounts.onboarded.return_value = False
        self.declare({"proxy": WANTED})
        await self.start(owner="missing")
        self.hass.services.async_call.assert_not_awaited()
        self.runner.patience = 0
        await self.runner.attempt()
        self.hass.services.async_call.assert_awaited_once_with("homeassistant", "restart", blocking=True)

    async def test_removals_come_after_changes_and_run_backwards_through_the_sections(self):
        self.home(HttpStore(dict(BASE)))
        self.declare({})
        await self.start()
        items, section = self.panel.items, self.panel.section.DEFINITION
        plain = section._replace(items=section.items._replace(restarts=False))
        self.runner.sections = {"areas": plain, "entities": plain, "http": section}
        pending = [items.Pending(name, key, items.Change(key, {}, after)) for name in ("http", "areas", "entities") for key, after in (("old", None), ("new", {}))]
        self.assertEqual([(item.section, item.key) for item in sorted(pending, key=self.runner.order)],
                         [("areas", "new"), ("entities", "new"), ("entities", "old"), ("areas", "old"), ("http", "new"), ("http", "old")])

    async def test_the_restart_comes_after_every_other_item(self):
        self.home(HttpStore(dict(BASE)))
        self.declare({"proxy": WANTED})
        await self.start()
        items, order = self.panel.items, []

        async def apply(item):
            order.append(item.section)
            return self.panel.wanted.Outcome("applied")

        plain = self.panel.section.ITEMS._replace(restarts=False)
        self.runner.sections["other"] = self.panel.section.DEFINITION._replace(items=plain)
        self.runner.pending = [items.Pending("http", "proxy", None), items.Pending("other", "a", None)]
        self.runner.apply = apply
        await self.runner.attempt()
        self.assertEqual(order, ["other", "http"])


if __name__ == "__main__":
    unittest.main()
