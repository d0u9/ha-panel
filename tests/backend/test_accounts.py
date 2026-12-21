"""Exercise account reconciliation against an invented HA user list."""

import importlib.util
import json
from pathlib import Path
import sys
import tempfile
from types import ModuleType, SimpleNamespace
import unittest
from unittest.mock import Mock, patch

ROOT = Path(__file__).resolve().parents[2] / "integration/ha_panel"


def module(name, **fields):
    result = ModuleType(name)
    result.__dict__.update(fields)
    return result


class InvalidAuth(RuntimeError):
    pass


class InvalidUser(RuntimeError):
    pass


class Provider:
    def __init__(self, passwords):
        self.passwords, self.changed = dict(passwords), []

    def async_get_username(self, user):
        return user.username

    async def async_add_auth(self, username, password):
        if username in self.passwords:
            raise InvalidUser
        self.passwords[username] = password

    async def async_get_or_create_credentials(self, data):
        return data

    async def async_validate_login(self, username, password):
        if self.passwords.get(username) != password:
            raise InvalidAuth

    async def async_change_password(self, username, password):
        self.passwords[username] = password
        self.changed.append(username)


def user(username, group="system-users", **fields):
    values = {"username": username, "name": username.title(), "is_active": True, "is_owner": False, "system_generated": False}
    return SimpleNamespace(**(values | fields), groups=[SimpleNamespace(id=group)])


class Auth:
    def __init__(self, users):
        self.users, self.updates, self.created = users, [], []

    async def async_get_users(self):
        return self.users

    async def async_create_user(self, name, group_ids):
        self.created.append((name, group_ids))
        return SimpleNamespace(name=name)

    async def async_link_user(self, created, credentials):
        created.username = credentials["username"]

    async def async_update_user(self, target, **changes):
        self.updates.append((target.username, changes))


def load(issues, provider, onboarded):
    onboarding = module("o", async_is_onboarded=lambda _hass: onboarded, async_add_listener=Mock())
    modules = {
        "test_ha_panel": module("test_ha_panel", __path__=[str(ROOT)]),
        "homeassistant": module("homeassistant"),
        "homeassistant.auth": module("homeassistant.auth"),
        "homeassistant.auth.const": module("a", GROUP_ID_ADMIN="system-admin", GROUP_ID_READ_ONLY="system-read-only", GROUP_ID_USER="system-users"),
        "homeassistant.auth.providers": module("homeassistant.auth.providers"),
        "homeassistant.auth.providers.homeassistant": module("p", async_get_provider=lambda _hass: provider, InvalidAuth=InvalidAuth, InvalidUser=InvalidUser),
        "homeassistant.components": module("homeassistant.components", onboarding=onboarding),
        "homeassistant.components.onboarding": onboarding,
        "homeassistant.const": module("c", EVENT_HOMEASSISTANT_STARTED="started"),
        "homeassistant.exceptions": module("e", HomeAssistantError=RuntimeError),
        "homeassistant.helpers": module("homeassistant.helpers", issue_registry=issues),
    }
    with patch.dict(sys.modules, modules):
        sys.modules.pop("test_ha_panel.accounts", None)
        return importlib.import_module("test_ha_panel.accounts"), onboarding


class AccountPolicyTest(unittest.IsolatedAsyncioTestCase):
    async def run_policy(self, users, declared, passwords, stored=None, onboarded=True):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        credentials = Path(folder.name, "credentials.json")
        credentials.write_text(json.dumps({"accounts": passwords}))
        store = SimpleNamespace(read=lambda *args: (json.dumps(declared).encode(), "", ""))
        self.issues, self.provider, self.auth = Mock(), Provider(stored or {}), Auth(users)
        hass = SimpleNamespace(auth=self.auth, bus=SimpleNamespace(async_listen=Mock()), async_create_task=Mock())

        async def executor(job, *args):
            return job(*args)

        hass.async_add_executor_job = executor
        accounts, self.onboarding = load(self.issues, self.provider, onboarded)
        await accounts.AccountPolicy(hass, store, Mock(), str(credentials)).reconcile()
        return accounts

    def problems(self):
        return json.loads(self.issues.async_create_issue.call_args.kwargs["translation_placeholders"]["details"])

    async def test_missing_account_is_created_and_undeclared_one_deactivated(self):
        owner = user("alice", "system-admin", is_owner=True)
        await self.run_policy([owner, user("carol")], {"alice": {"name": "Alice", "group": "admin"}, "bob": {"name": "Bob", "group": "read-only"}},
                              {"alice": "a-pass", "bob": "b-pass"}, {"alice": "a-pass"})
        self.assertEqual(self.auth.created, [("Bob", ["system-read-only"])])
        self.assertEqual(self.provider.passwords["bob"], "b-pass")
        self.assertEqual(self.auth.updates, [("carol", {"is_active": False})])
        self.issues.async_delete_issue.assert_called_once()

    async def test_changed_password_group_and_state_are_put_back(self):
        await self.run_policy([user("bob", is_active=False)], {"bob": {"name": "Bob", "group": "read-only"}}, {"bob": "b-pass"}, {"bob": "edited"})
        self.assertEqual(self.provider.changed, ["bob"])
        self.assertEqual(self.auth.updates, [("bob", {"name": "Bob", "is_active": True, "group_ids": ["system-read-only"]})])

    async def test_owner_keeps_its_group_and_account_without_password_is_reported(self):
        owner = user("alice", "system-admin", is_owner=True, name="Alice")
        await self.run_policy([owner], {"alice": {"name": "Alice", "group": "user"}, "bob": {"name": "Bob", "group": "user"}}, {"alice": "a-pass"}, {"alice": "a-pass"})
        self.assertEqual(self.auth.updates, [])
        self.assertEqual(self.problems()["failures"], [{"account": "bob", "error": "No password in the credentials file."}])

    async def test_nothing_is_touched_before_onboarding(self):
        await self.run_policy([], {"bob": {"name": "Bob", "group": "user"}}, {"bob": "b-pass"}, onboarded=False)
        self.assertEqual(self.auth.created, [])
        self.onboarding.async_add_listener.assert_called_once()

    async def test_login_left_without_a_user_is_finished(self):
        await self.run_policy([], {"bob": {"name": "Bob", "group": "user"}}, {"bob": "b-pass"}, {"bob": "stale"})
        self.assertEqual(self.auth.created, [("Bob", ["system-users"])])
        self.assertEqual(self.provider.passwords["bob"], "b-pass")

    def test_account_contract(self):
        accounts, _ = load(Mock(), Provider({}), True)
        accounts.validate(b'{"bob": {"name": "Bob", "group": "read-only"}}')
        for content in (b'{"Bob": {"name": "Bob", "group": "user"}}', b'{"bob": {"name": "Bob", "group": "owner"}}', b'{"bob": {"name": "Bob"}}', b"[]"):
            with self.assertRaises(accounts.InvalidData):
                accounts.validate(content)


if __name__ == "__main__":
    unittest.main()
