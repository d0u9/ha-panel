"""Verify account names resolve to HA user IDs."""

import importlib.util
from pathlib import Path
from types import SimpleNamespace
import unittest

path = Path(__file__).resolve().parents[2] / "integration/ha_panel/users.py"
spec = importlib.util.spec_from_file_location("test_users_module", path)
users = importlib.util.module_from_spec(spec)
spec.loader.exec_module(users)


def user(user_id, *usernames):
    return SimpleNamespace(id=user_id, credentials=[SimpleNamespace(data={"username": name}) for name in usernames])


class Auth:
    async def async_get_users(self):
        return [user("id-alice", "alice"), user("id-system"), user("id-bob", "bob")]


class UsersTest(unittest.IsolatedAsyncioTestCase):
    async def test_names_resolve_and_unknown_names_are_reported(self):
        table = {"alice": ["environment"], "carol": ["settings"]}
        resolved, unknown = await users.async_resolve_users(SimpleNamespace(auth=Auth()), table)
        self.assertEqual(resolved, {"id-alice": ["environment"]})
        self.assertEqual(unknown, ["carol"])
