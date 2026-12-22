"""Exercise account reconciliation against an invented HA user list."""

import importlib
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


def login(username, provider="homeassistant"):
    return SimpleNamespace(auth_provider_type=provider, data={"username": username})


def user(username, group="system-users", provider="homeassistant", **fields):
    values = {"id": f"id-{username}", "credentials": [login(username, provider)], "name": username.title(), "is_active": True, "is_owner": False, "system_generated": False}
    return SimpleNamespace(**(values | fields), groups=[SimpleNamespace(id=group)])


class Auth:
    def __init__(self, users):
        self.users, self.updates, self.created = users, [], []

    async def async_get_users(self):
        return self.users

    async def async_create_user(self, name, group_ids):
        self.created.append((name, group_ids))
        created = user(name.lower(), group_ids[0], credentials=[])
        self.users.append(created)
        return created

    async def async_link_user(self, created, credentials):
        created.credentials.append(login(credentials["username"]))

    async def async_update_user(self, target, **changes):
        self.updates.append((target.credentials[0].data["username"], changes))
        if "group_ids" in changes:
            target.groups = [SimpleNamespace(id=group) for group in changes["group_ids"]]
        target.__dict__.update({key: value for key, value in changes.items() if key != "group_ids"})


def load(issues, provider, onboarded):
    onboarding = module("o", async_is_onboarded=lambda _hass: onboarded, async_add_listener=Mock())
    modules = {
        "test_ha_panel": module("test_ha_panel", __path__=[str(ROOT)]),
        "homeassistant": module("homeassistant"),
        "homeassistant.auth": module("u", EVENT_USER_ADDED="user_added", EVENT_USER_UPDATED="user_updated", EVENT_USER_REMOVED="user_removed"),
        "homeassistant.auth.const": module("a", GROUP_ID_ADMIN="system-admin", GROUP_ID_READ_ONLY="system-read-only", GROUP_ID_USER="system-users"),
        "homeassistant.auth.providers": module("homeassistant.auth.providers"),
        "homeassistant.auth.providers.homeassistant": module("p", async_get_provider=lambda _hass: provider, InvalidAuth=InvalidAuth, InvalidUser=InvalidUser),
        "homeassistant.components": module("homeassistant.components", onboarding=onboarding),
        "homeassistant.components.onboarding": onboarding,
        "homeassistant.const": module("c", EVENT_HOMEASSISTANT_STARTED="started"),
        "homeassistant.exceptions": module("e", HomeAssistantError=RuntimeError),
        "homeassistant.helpers": module("homeassistant.helpers", issue_registry=issues),
        # The layer also knows registries and connections and serves pages; nothing here uses that.
        "test_ha_panel.ha.connections": Mock(KINDS={}),
        "test_ha_panel.ha.documents": Mock(KINDS={}),
        "test_ha_panel.ha.proxy": Mock(KINDS={}),
        "test_ha_panel.ha.release": Mock(KINDS={}),
        "test_ha_panel.ha.entities": Mock(KINDS={}),
        "test_ha_panel.ha.mqtt": Mock(KINDS={}),
        "test_ha_panel.ha.registries": Mock(KINDS={}),
        "test_ha_panel.ha.serve": Mock(),
    }
    with patch.dict(sys.modules, modules):
        home = importlib.import_module("test_ha_panel.ha.home")
        return importlib.import_module("test_ha_panel.accounts"), home.Home, onboarding


class AccountPolicyTest(unittest.IsolatedAsyncioTestCase):
    async def run_policy(self, users, declared, passwords, stored=None, onboarded=True):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        credentials = Path(folder.name, "credentials.json")
        credentials.write_text(json.dumps({"accounts": passwords}))
        store = SimpleNamespace(read=lambda *args: (json.dumps(declared).encode(), "", ""))
        self.issues, self.provider, self.auth = Mock(), Provider(stored or {}), Auth(users)
        self.hass = SimpleNamespace(auth=self.auth, bus=SimpleNamespace(async_listen=Mock()), async_create_task=Mock())
        accounts, home, self.onboarding = load(self.issues, self.provider, onboarded)
        self.logger = Mock()
        self.policy = accounts.AccountPolicy(home(self.hass), store, self.logger, str(credentials))
        await self.policy.reconcile()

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
        changes = [call.kwargs["extra"] for call in self.logger.info.call_args_list]
        self.assertEqual(changes, [{"account": "carol", "change": "deactivated"}, {"account": "bob", "change": "created"}])
        await self.policy.reconcile()
        # Applying the same accounts again writes nothing.
        self.assertEqual((len(self.auth.created), len(self.auth.updates), self.provider.changed, self.logger.info.call_count), (1, 1, [], 2))

    async def test_logins_of_other_providers_and_system_users_are_left_alone(self):
        await self.run_policy([user("carol", provider="command_line"), user("system", system_generated=True)], {}, {})
        self.assertEqual(self.auth.updates, [])

    async def test_changed_password_group_and_state_are_put_back(self):
        await self.run_policy([user("bob", is_active=False)], {"bob": {"name": "Bob", "group": "read-only"}}, {"bob": "b-pass"}, {"bob": "edited"})
        self.assertEqual(self.provider.changed, ["bob"])
        self.assertEqual(self.auth.updates, [("bob", {"name": "Bob", "is_active": True, "group_ids": ["system-read-only"]})])

    async def test_owner_keeps_its_group_and_account_without_password_is_reported(self):
        owner = user("alice", "system-admin", is_owner=True, name="Alice")
        await self.run_policy([owner], {"alice": {"name": "Alice", "group": "user"}, "bob": {"name": "Bob", "group": "user"}}, {"alice": "a-pass"}, {"alice": "a-pass"})
        self.assertEqual(self.auth.updates, [])
        self.assertEqual(self.problems()["failures"], [{"account": "bob", "error": "No password in the credentials file."}])

    async def test_without_a_list_no_account_is_managed_but_an_empty_one_closes_them(self):
        await self.run_policy([user("carol")], None, {})
        self.assertEqual(self.auth.updates, [])
        self.issues.async_create_issue.assert_not_called()
        self.policy.store.read = lambda *args: (b"{}", "", "")
        await self.policy.reconcile()
        self.assertEqual(self.auth.updates, [("carol", {"is_active": False})])

    async def test_a_missing_document_reads_as_no_list(self):
        accounts, _, _ = load(Mock(), Provider({}), True)
        store = importlib.import_module("test_store").PanelStore
        with tempfile.TemporaryDirectory() as folder:
            content, _, _ = store(Path(folder).resolve(), {"accounts": accounts.DEFINITION}).read("accounts", "accounts.json")
        self.assertIsNone(accounts.decode_accounts(content))
        self.assertEqual(accounts.required_secrets(content), [])

    async def test_unreadable_configuration_is_reported_and_touches_no_account(self):
        await self.run_policy([user("carol")], [], {})
        self.assertEqual(self.auth.updates, [])
        self.assertEqual(self.problems()["failures"], [{"error": "Invalid account configuration."}])
        self.policy.store.read = lambda *args: (b"{}", "", "")
        Path(self.policy.credentials).write_text("{broken")
        await self.policy.reconcile()
        self.assertEqual(self.auth.updates, [])
        self.assertEqual(self.problems()["failures"], [{"error": "Credentials file is not JSON."}])

    async def test_nothing_is_touched_before_onboarding(self):
        await self.run_policy([user("carol")], {"bob": {"name": "Bob", "group": "user"}}, {"bob": "b-pass"}, onboarded=False)
        self.assertEqual((self.auth.created, self.auth.updates), ([], []))
        self.policy.register()
        (event, started), = (call.args for call in self.hass.bus.async_listen.call_args_list)
        self.assertEqual(event, "started")
        await started(None)
        self.onboarding.async_add_listener.assert_called_once()
        self.onboarding.async_add_listener.call_args.args[1]()
        self.hass.async_create_task.call_args.args[0].close()

    async def test_login_left_without_a_user_is_finished(self):
        await self.run_policy([], {"bob": {"name": "Bob", "group": "user"}}, {"bob": "b-pass"}, {"bob": "stale"})
        self.assertEqual(self.auth.created, [("Bob", ["system-users"])])
        self.assertEqual(self.provider.passwords["bob"], "b-pass")

    def test_account_contract(self):
        accounts, _, _ = load(Mock(), Provider({}), True)
        accounts.validate(b'{"bob": {"name": "Bob", "group": "read-only"}}')
        for content in (b'{"Bob": {"name": "Bob", "group": "user"}}', b'{"bob": {"name": "Bob", "group": "owner"}}', b'{"bob": {"name": "Bob"}}', b"[]"):
            with self.assertRaises(accounts.InvalidData):
                accounts.validate(content)


if __name__ == "__main__":
    unittest.main()
