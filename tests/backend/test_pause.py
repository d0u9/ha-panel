"""Exercise the pause on a release this panel was not tested on."""

import importlib
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import unittest
from unittest.mock import AsyncMock, Mock, patch

from support import module
from test_native_yaml import NativeCase, entry

ROOT = Path(__file__).resolve().parents[2] / "integration/ha_panel"
with patch.dict(sys.modules, {"pause_ha_panel": module("pause_ha_panel", __path__=[str(ROOT)]), "homeassistant": None}):
    pause, store_module, wanted = (importlib.import_module(f"pause_ha_panel.{name}") for name in ("pause", "store", "wanted"))

UNTESTED = wanted.Release("2099.1", ("2026.12",))


class StartTest(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        folder = TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name).resolve() / "data"
        self.store = store_module.PanelStore(self.root, {})

    def home(self, owner=True, onboarded=True):
        accounts = [wanted.ExistingAccount("alice", "id-alice", False, True)] if owner else []
        return SimpleNamespace(read=AsyncMock(return_value=accounts), onboarded=lambda: onboarded)

    async def test_an_existing_home_is_paused_until_the_release_is_accepted(self):
        self.store.create_record()
        self.assertTrue(await pause.starts_paused(self.home(), self.store, UNTESTED))
        runner, logger = Mock(), Mock()
        self.assertTrue(await pause.accept(self.store, UNTESTED, runner, logger))
        runner.resume.assert_called_once_with()
        restarted = store_module.PanelStore(self.root, {})
        self.assertFalse(await pause.starts_paused(self.home(), restarted, UNTESTED))
        self.assertTrue(await pause.starts_paused(self.home(), restarted, UNTESTED._replace(series="2099.2")))

    async def test_a_tested_release_is_not_paused(self):
        self.store.create_record()
        self.assertFalse(await pause.starts_paused(self.home(), self.store, wanted.Release("2026.12", ("2026.12",))))

    async def test_a_home_from_before_the_panel_is_paused(self):
        self.assertTrue(await pause.starts_paused(self.home(), self.store, UNTESTED))

    async def test_a_new_reset_or_interrupted_new_home_accepts_its_release(self):
        for home in (self.home(owner=False, onboarded=False), self.home(onboarded=False)):
            store = store_module.PanelStore(self.root, {})
            self.assertFalse(await pause.starts_paused(home, store, UNTESTED))
            # The record is written only with the owner, so nothing says yet that the home is not new.
            self.assertFalse(store.has_record())
            self.assertEqual(store.accepted_release(), "2099.1")
        store.create_record()
        self.assertFalse(await pause.starts_paused(self.home(), store_module.PanelStore(self.root, {}), UNTESTED))

    async def test_an_interrupted_upgrade_of_onboarding_is_no_new_home(self):
        self.store.create_record()
        self.assertTrue(await pause.starts_paused(self.home(onboarded=False), self.store, UNTESTED))

    async def test_an_unreadable_record_keeps_the_pause(self):
        self.root.mkdir()
        (self.root / ".applied.json").write_text("{broken")
        self.assertTrue(await pause.starts_paused(self.home(), self.store, UNTESTED))
        runner = Mock()
        self.assertFalse(await pause.accept(self.store, UNTESTED, runner, Mock()))
        runner.resume.assert_not_called()
        self.assertEqual((self.root / ".applied.json").read_text(), "{broken")


class PausedTest(NativeCase):
    section, document = "automations", "automations.yaml"

    async def test_nothing_is_tried_until_the_pause_ends(self):
        self.edit([])
        self.declare([entry("1")])
        await self.start()
        self.edit([entry("1", "Edited"), entry("home")])
        before = self.file.read_bytes()
        self.declare([entry("1", "Changed")])
        self.reload.reset_mock()
        await self.start(paused=True)
        self.assertEqual((self.file.read_bytes(), self.preserved(), len(self.runner.pending)), (before, [], 1))
        self.reload.assert_not_awaited()
        self.assertIsNone(self.runner.retry_timer.task)
        self.assertIsNone(self.runner.stop_listening)
        self.assertEqual(json.loads((self.root / "data/.applied.json").read_text())["sections"]["automations"]["contract"].keys(), {"1"})
        self.runner.resume()
        await self.runner.resuming
        self.assertEqual((self.written(), self.kept(), self.runner.pending), ([entry("1", "Changed"), entry("home")], [[entry("1", "Edited")]], []))

    async def test_a_refused_contract_is_reported_during_the_pause(self):
        self.edit([])
        self.declare([{"alias": "Without an ID"}])
        await self.start(paused=True)
        self.assertEqual(self.problems(), [{"error": "Every entry needs an id of its own."}])


if __name__ == "__main__":
    unittest.main()
