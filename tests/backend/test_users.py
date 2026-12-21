"""Verify account names resolve to HA user IDs."""

import importlib.util
from pathlib import Path
import sys
from types import ModuleType, SimpleNamespace
import unittest
from unittest.mock import Mock

auth_module = ModuleType("homeassistant.auth")
auth_module.__dict__.update(EVENT_USER_ADDED="user_added", EVENT_USER_UPDATED="user_updated", EVENT_USER_REMOVED="user_removed")
sys.modules.setdefault("homeassistant", ModuleType("homeassistant"))
sys.modules.setdefault("homeassistant.auth", auth_module)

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

    async def test_table_is_published_again_when_users_change(self):
        listeners, published = {}, []

        async def publish(resolved):
            published.append(resolved)

        bus = SimpleNamespace(async_listen=lambda event, job: listeners.setdefault(event, job))
        hass = SimpleNamespace(auth=Auth(), bus=bus)
        await users.async_track_users(hass, {"alice": ["environment"]}, Mock(), publish)
        await listeners["user_added"](None)
        self.assertEqual(published, [{"id-alice": ["environment"]}] * 2)
        self.assertEqual(set(listeners), {"user_added", "user_updated", "user_removed"})
