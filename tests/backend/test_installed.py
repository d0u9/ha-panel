"""Verify when an installation stops being new, with no Home Assistant module present."""

import importlib
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
from types import ModuleType, SimpleNamespace
import unittest
from unittest.mock import Mock, patch

package = ModuleType("installed_ha_panel")
package.__path__ = [str(Path(__file__).resolve().parents[2] / "integration/ha_panel")]
with patch.dict(sys.modules, {"installed_ha_panel": package, "homeassistant": None}):
    installed = importlib.import_module("installed_ha_panel.installed")
    store_module = importlib.import_module("installed_ha_panel.store")
    wanted = importlib.import_module("installed_ha_panel.wanted")


class InstalledTest(unittest.IsolatedAsyncioTestCase):
    async def test_the_record_appears_with_the_owner_and_is_never_replaced(self):
        folder = TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        # The path is part of the contract with the configuration repository.
        record = Path(folder.name).resolve() / "ha_panel/data/.applied.json"
        accounts, watches = [wanted.ExistingAccount("bob", "id-bob", True, False)], []

        async def read(kind):
            return accounts

        home = SimpleNamespace(read=read, watch=lambda *watch: watches.append(watch))
        await installed.mark_installed(home, store_module.PanelStore(record.parent, {}), Mock())
        (kinds, changed), = watches
        self.assertEqual(kinds, (wanted.Account,))
        self.assertFalse(record.exists())
        accounts.append(wanted.ExistingAccount("alice", "id-alice", False, True))
        await changed()
        self.assertEqual(json.loads(record.read_text()), {"sections": {}})
        record.write_text('{"kept": true}')
        await changed()
        self.assertEqual(record.read_text(), '{"kept": true}')

    async def test_only_a_home_without_an_owner_forgets_what_was_applied(self):
        accounts, store = [], Mock()

        async def read(kind):
            return accounts

        home = SimpleNamespace(read=read)
        store.forget_items.side_effect = [None, OSError]
        await installed.start_anew(home, store)
        # An unreadable record is reported by the comparison that follows.
        await installed.start_anew(home, store)
        accounts.append(wanted.ExistingAccount("alice", "id-alice", False, True))
        await installed.start_anew(home, store)
        self.assertEqual(store.forget_items.call_count, 2)

    async def test_a_failed_write_is_logged_and_does_not_stop_the_panel(self):
        async def read(kind):
            return [wanted.ExistingAccount("alice", "id-alice", False, True)]

        logger = Mock()
        await installed.mark_installed(SimpleNamespace(read=read, watch=Mock()), SimpleNamespace(create_record=Mock(side_effect=PermissionError)), logger)
        logger.warning.assert_called_once()


if __name__ == "__main__":
    unittest.main()
