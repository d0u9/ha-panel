"""Verify account names resolve to user IDs, with no Home Assistant module present."""

import importlib
from pathlib import Path
import sys
from types import ModuleType, SimpleNamespace
import unittest
from unittest.mock import Mock, patch

package = ModuleType("users_ha_panel")
package.__path__ = [str(Path(__file__).resolve().parents[2] / "integration/ha_panel")]
with patch.dict(sys.modules, {"users_ha_panel": package, "homeassistant": None}):
    users = importlib.import_module("users_ha_panel.users")
    wanted = importlib.import_module("users_ha_panel.wanted")

ACCOUNTS = [wanted.ExistingAccount("alice", "id-alice", False, True), wanted.ExistingAccount("bob", "id-bob", True, False)]


class UsersTest(unittest.IsolatedAsyncioTestCase):
    def test_names_resolve_and_unknown_names_are_reported(self):
        resolved, unknown = users.resolve_users(ACCOUNTS, {"alice": ["environment"], "carol": ["settings"]})
        self.assertEqual(resolved, {"id-alice": ["environment"]})
        self.assertEqual(unknown, ["carol"])

    async def test_table_is_published_again_when_users_change(self):
        watches, published = [], []

        async def read(kind):
            return ACCOUNTS

        async def publish(resolved):
            published.append(resolved)

        home = SimpleNamespace(read=read, watch=lambda *watch: watches.append(watch))
        await users.track_users(home, {"alice": ["environment"]}, Mock(), publish)
        (kinds, changed), = watches
        await changed()
        self.assertEqual(kinds, (wanted.Account,))
        self.assertEqual(published, [{"id-alice": ["environment"]}] * 2)


if __name__ == "__main__":
    unittest.main()
