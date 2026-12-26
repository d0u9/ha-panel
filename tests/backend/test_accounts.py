"""Exercise the accounts section, from the contract to an invented HA user list."""

import io
import json
from pathlib import Path
from types import SimpleNamespace
import unittest
from unittest.mock import AsyncMock, Mock, patch
import zipfile

from support import ContractCase, load_panel, module

ROOT = Path(__file__).resolve().parents[2] / "integration/ha_panel"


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
        if username not in self.passwords:
            raise InvalidUser
        self.passwords[username] = password
        self.changed.append(username)


def login(username, provider="homeassistant"):
    return SimpleNamespace(auth_provider_type=provider, data={"username": username})


def user(username, group="system-users", provider="homeassistant", **fields):
    values = {"id": f"id-{username}", "credentials": [login(username, provider)], "name": username.title(), "is_active": True, "is_owner": False, "system_generated": False}
    return SimpleNamespace(**(values | fields), groups=[SimpleNamespace(id=group)])


def owner():
    return user("alice", "system-admin", is_owner=True)


# Every list names the owner.
OWNER = {"alice": {"name": "Alice", "group": "owner"}}
OWNER_PASSWORD = {"alice": "a-pass"}
BOB = {"bob": {"name": "Bob", "group": "user"}}
PASSWORDS = OWNER_PASSWORD | {"bob": "b-pass"}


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
        "test_ha_panel.ha.onboarding": Mock(KINDS={}),
        "test_ha_panel.ha.connections": Mock(KINDS={}),
        "test_ha_panel.ha.documents": Mock(KINDS={}),
        "test_ha_panel.ha.proxy": Mock(KINDS={}),
        "test_ha_panel.ha.release": Mock(KINDS={}),
        "test_ha_panel.ha.entities": Mock(KINDS={}),
        "test_ha_panel.ha.matter": Mock(KINDS={}),
        "test_ha_panel.ha.mqtt": Mock(KINDS={}),
        "test_ha_panel.ha.registries": Mock(KINDS={}),
        "test_ha_panel.ha.serve": Mock(),
    }
    panel = load_panel("accounts", modules)
    panel.onboarding = onboarding
    return panel


class AccountsTest(ContractCase):
    section, document = "accounts", "accounts.json"

    def home(self, users, passwords=None, onboarded=True):
        self.issues, self.provider, self.auth = Mock(), Provider(passwords or {}), Auth(users)
        self.hass = SimpleNamespace(auth=self.auth, bus=SimpleNamespace(async_listen=Mock()), async_create_task=Mock(), is_stopping=False, state="running",
                                    data={"ha_panel": {"user_save_seconds": 0}})
        self.panel = load(self.issues, self.provider, onboarded)

    async def start(self, **options):
        for writes in (self.auth.created, self.auth.updates, self.provider.changed):
            writes.clear()
        await super().start(**options)

    def written(self):
        return self.auth.created + self.auth.updates + self.provider.changed

    async def installed(self, *others):
        """An installation where alice, bob and others exist as declared."""
        self.home([owner(), user("bob"), *others], PASSWORDS)
        self.declare(OWNER | BOB, PASSWORDS)
        await self.start()

    async def test_only_what_the_contract_declares_is_touched_and_only_once(self):
        self.home([owner(), user("carol")], OWNER_PASSWORD)
        self.declare(OWNER | BOB, PASSWORDS)
        await self.start()
        self.assertEqual(self.written(), [("Bob", ["system-users"])])
        self.assertEqual(self.provider.passwords["bob"], "b-pass")
        self.assertEqual(self.runner.pending, [])
        self.assertIsNone(self.runner.stop_listening)
        await self.start()
        self.assertEqual(self.written(), [])

    async def test_edits_made_in_home_assistant_survive_an_unchanged_contract(self):
        await self.installed()
        bob = self.auth.users[1]
        bob.name, bob.is_active, self.provider.passwords["bob"] = "Robert", False, "edited"
        await self.start()
        self.assertEqual((self.written(), bob.name, bob.is_active, self.provider.passwords["bob"]), ([], "Robert", False, "edited"))

    async def test_only_the_changed_field_is_applied(self):
        await self.installed()
        bob = self.auth.users[1]
        bob.name, self.provider.passwords["bob"] = "Robert", "edited"
        self.declare(OWNER | {"bob": {"name": "Bob", "group": "read-only"}}, PASSWORDS)
        await self.start()
        self.assertEqual(self.written(), [("bob", {"group_ids": ["system-read-only"]})])
        self.assertEqual((bob.name, self.provider.passwords["bob"]), ("Robert", "edited"))
        self.assertEqual(self.store.conflict_versions("accounts"), [])

    async def test_the_contract_wins_a_conflict_and_the_edit_is_preserved(self):
        await self.installed()
        self.auth.users[1].name = "Robert"
        self.declare(OWNER | {"bob": {"name": "Bobby", "group": "user"}}, PASSWORDS)
        await self.start()
        self.assertEqual(self.written(), [("bob", {"name": "Bobby"})])
        self.assertEqual([json.loads(document) for document in self.preserved()], [{"bob": {"name": "Robert", "group": "user"}}])

    async def test_a_removed_account_is_deactivated_and_one_never_declared_is_not(self):
        await self.installed(user("carol"))
        self.declare(OWNER, OWNER_PASSWORD)
        await self.start()
        self.assertEqual(self.written(), [("bob", {"is_active": False})])
        self.declare(OWNER | BOB, PASSWORDS)
        await self.start()
        self.assertEqual(self.written(), [("bob", {"is_active": True})])

    async def test_the_first_contract_keeps_a_copy_of_what_it_replaces(self):
        self.home([owner(), user("bob", name="Robert")], PASSWORDS)
        self.declare(OWNER | BOB, PASSWORDS)
        await self.start()
        self.assertEqual(self.written(), [("bob", {"name": "Bob"})])
        self.assertEqual(len(self.store.conflict_versions("accounts")), 1)

    async def test_logins_of_other_providers_are_left_alone(self):
        await self.installed(user("bob", provider="command_line", name="Other"))
        self.assertEqual(json.loads((await self.runner.actual())["accounts"]), OWNER | BOB)
        self.declare(OWNER, OWNER_PASSWORD)
        await self.start()
        self.assertEqual((self.written(), self.auth.users[2].is_active), ([("bob", {"is_active": False})], True))

    async def test_a_missing_section_folder_removes_nothing(self):
        await self.installed()
        (self.contract / "desired/accounts/accounts.json").unlink()
        (self.contract / "desired/accounts").rmdir()
        await self.start()
        self.assertEqual((self.written(), self.stored()), ([], OWNER | BOB))

    async def test_a_changed_password_is_applied_and_never_recorded(self):
        await self.installed()
        self.declare(OWNER | BOB, PASSWORDS | {"bob": "new-pass"})
        await self.start()
        self.assertEqual((self.written(), self.provider.passwords["bob"]), (["bob"], "new-pass"))
        for path in (self.root / "data").rglob("*"):
            if path.is_file():
                self.assertNotIn(b"-pass", path.read_bytes())

    async def test_panel_and_contract_changes_are_both_kept(self):
        await self.installed()
        edited = OWNER | {"bob": {"name": "Robert", "group": "user"}}
        self.store.save("accounts", "accounts.json", json.dumps(edited).encode(), self.store.current_revision("accounts", "accounts.json"))
        await self.runner.saved("accounts")
        self.assertEqual(self.written(), [("bob", {"name": "Robert"})])
        self.assertEqual(self.store.statuses()["accounts"]["status"], "modified")
        self.declare(OWNER | {"bob": {"name": "Bob", "group": "admin"}}, PASSWORDS)
        await self.start()
        self.assertEqual(self.stored()["bob"], {"name": "Robert", "group": "admin"})
        self.assertEqual(self.written(), [("bob", {"group_ids": ["system-admin"]})])

    async def test_an_item_that_failed_or_was_interrupted_is_applied_by_the_next_start(self):
        self.home([owner()], OWNER_PASSWORD)
        self.declare(OWNER | BOB, PASSWORDS)
        self.auth.async_create_user = AsyncMock(side_effect=RuntimeError("busy"))
        await self.start()
        self.assertEqual(self.problems(), [{"item": "bob", "error": "busy"}])
        await self.runner.attempt()
        # Logged once, and without the account's name.
        self.logger.warning.assert_called_once_with("Items not applied", extra={"section": "accounts", "count": 1, "refused": []})
        self.assertIsNotNone(self.runner.retry_timer.task)
        del self.auth.async_create_user
        await self.start()
        self.assertEqual((self.written(), self.problems()), ([("Bob", ["system-users"])], []))

    async def test_no_account_is_made_before_the_owner(self):
        # Home Assistant would make the first one the owner.
        self.home([])
        self.declare(BOB | OWNER, PASSWORDS)
        await self.start(owner="missing")
        self.assertEqual((self.written(), self.problems(), len(self.runner.pending)), ([], [], 2))
        self.auth.users.append(owner())
        self.provider.passwords |= OWNER_PASSWORD
        await self.runner.attempt()
        self.assertEqual((self.auth.created, self.runner.pending), ([("Bob", ["system-users"])], []))

    async def test_another_owner_is_refused_and_the_other_accounts_still_apply(self):
        self.home([owner(), user("bob")], PASSWORDS)
        self.declare({"alice": {"name": "Alice", "group": "admin"}, "bob": {"name": "Bob", "group": "owner"}, "carol": {"name": "Carol", "group": "user"}},
                     PASSWORDS | {"carol": "c-pass"})
        await self.start()
        self.assertEqual(self.problems(), [{"item": "bob", "error": "Home Assistant has another owner."}])
        self.assertEqual(self.written(), [("Carol", ["system-users"])])
        # Only a changed declaration tries again.
        self.assertIsNone(self.runner.retry_timer.task)

    async def test_an_invalid_contract_or_unreadable_password_file_touches_nothing(self):
        await self.installed()
        self.declare(BOB, PASSWORDS)
        await self.start()
        self.assertEqual((self.written(), self.stored()), ([], OWNER | BOB))
        self.assertEqual(self.problems(), [{"error": "Exactly one account must have the group owner, found 0."}])
        self.declare(OWNER | BOB, PASSWORDS)
        (self.contract / "credentials.json").write_text("{broken")
        await self.start()
        self.assertEqual((self.written(), self.problems()), ([], [{"error": "Credentials file is not JSON."}]))

    async def test_a_missing_password_is_named_by_its_account(self):
        self.home([owner()], OWNER_PASSWORD)
        self.declare(OWNER | BOB, OWNER_PASSWORD)
        await self.start()
        self.assertEqual((self.written(), self.problems()), ([], [{"item": "bob", "error": "Its secret is missing in the credentials file."}]))

    async def test_nothing_is_written_before_onboarding(self):
        self.home([], onboarded=False)
        self.declare(OWNER | BOB, PASSWORDS)
        await self.start(owner="missing")
        self.assertEqual((self.written(), self.problems(), len(self.runner.pending)), ([], [], 2))
        started = dict(call.args for call in self.hass.bus.async_listen.call_args_list)["started"]
        await started(None)
        self.panel.onboarding.async_add_listener.assert_called_once()

    async def test_a_reset_home_gets_everything_again(self):
        await self.installed()
        self.home([owner()], OWNER_PASSWORD)
        await self.start(owner="missing")
        self.assertEqual(self.written(), [("Bob", ["system-users"])])

    async def test_a_stored_list_in_the_older_format_is_replaced_and_preserved(self):
        self.home([owner(), user("bob")], PASSWORDS)
        self.declare(OWNER | BOB, PASSWORDS)
        old = json.dumps({"alice": {"name": "Alice", "group": "admin"}} | BOB)
        (self.root / "data/accounts").mkdir(parents=True)
        (self.root / "data/accounts/accounts.json").write_text(old)
        await self.start()
        self.assertEqual((self.stored(), self.written()), (OWNER | BOB, []))
        self.assertEqual(self.preserved(), [old])

    async def test_an_unreadable_record_stops_every_change(self):
        await self.installed()
        self.declare(OWNER, OWNER_PASSWORD)
        for record in ("{broken", '{"accounts": {"items": {}}}', '{"sections": {"accounts": {"items": []}}}', '{"sections": {}, "release": 1}', "[]"):
            (self.root / "data/.applied.json").write_text(record)
            with self.assertRaises(self.panel.store.InvalidData):
                self.panel.store.PanelStore(self.root / "data", {}).recorded()
        store = self.panel.store.PanelStore(self.root / "data", {"accounts": self.panel.section.DEFINITION})
        pending = self.panel.reconcile.reconcile(self.contract, store, "existing")
        self.assertEqual({item.state for item in pending}, {"refused"})
        self.assertEqual((self.root / "data/.applied.json").read_text(), "[]")

    async def test_without_a_contract_nothing_is_managed(self):
        self.home([owner(), user("carol")])
        await self.start(contract=False)
        self.assertEqual((self.written(), self.problems()), ([], []))

    async def test_an_export_has_the_accounts_as_the_home_has_them(self):
        await self.installed(user("carol"))
        self.auth.users[1].name = "Robert"
        actual = await self.runner.actual()
        self.assertEqual(json.loads(actual["accounts"]), OWNER | {"bob": {"name": "Robert", "group": "user"}})
        with zipfile.ZipFile(io.BytesIO(self.store.export_package("accounts", actual))) as archive:
            self.assertEqual(archive.read("accounts/accounts.json"), actual["accounts"])
            self.assertEqual(archive.read("secrets-required").decode(), "accounts/alice\naccounts/bob")

    async def test_an_account_gets_its_password_only_once_its_user_is_saved(self):
        self.home([owner()], OWNER_PASSWORD)
        self.declare(OWNER | BOB, PASSWORDS)
        saves = []

        async def saved(seconds):
            saves.append((seconds, list(self.auth.created), "bob" in self.provider.passwords))

        self.hass.data["ha_panel"]["user_save_seconds"] = 7
        with patch.object(self.panel.ha.accounts.asyncio, "sleep", saved):
            await self.start()
        self.assertEqual(saves, [(7, [("Bob", ["system-users"])], False)])
        self.assertEqual(self.provider.passwords["bob"], "b-pass")

    async def test_nothing_is_created_or_recorded_while_home_assistant_stops(self):
        self.home([owner()], OWNER_PASSWORD)
        self.declare(OWNER | BOB, PASSWORDS)
        self.hass.is_stopping = True
        await self.start()
        self.assertEqual((self.written(), self.store.recorded_items("accounts")), ([], ({}, {})))
        # Stopping in the middle: no password without a saved user, and no record.
        self.hass.is_stopping = False
        create = self.auth.async_create_user

        async def create_and_stop(*args, **options):
            self.hass.is_stopping = True
            return await create(*args, **options)

        self.auth.async_create_user = create_and_stop
        await self.start()
        self.assertEqual(("bob" in self.provider.passwords, "bob" in self.store.recorded_items("accounts")[0]), (False, False))
        self.auth.async_create_user, self.hass.is_stopping = create, False
        await self.start()
        self.assertEqual((self.provider.passwords["bob"], self.runner.pending, len(self.auth.users)), ("b-pass", [], 2))

    async def test_a_recorded_account_whose_user_was_lost_is_finished_in_its_group(self):
        await self.installed()
        self.auth.users.pop()
        await self.start()
        self.assertEqual(self.auth.created, [("Bob", ["system-users"])])
        # One deleted in Home Assistant has no password either and stays deleted.
        self.auth.users.pop()
        del self.provider.passwords["bob"]
        await self.start()
        self.assertEqual(self.written(), [])

    async def test_an_account_with_more_rights_than_declared_is_shown_and_not_changed(self):
        await self.installed(user("carol", "system-admin"))
        self.auth.users[1].groups = [SimpleNamespace(id="system-users"), SimpleNamespace(id="system-admin")]
        await self.start()
        shown = [call.args[2] for call in self.issues.async_create_issue.call_args_list if call.kwargs["translation_key"] == "concern"]
        self.assertEqual((shown, self.written()), (["concern_accounts_bob"], []))
        # Declared so, it is no concern.
        self.declare(OWNER | {"bob": {"name": "Bob", "group": "admin"}}, PASSWORDS)
        await self.start()
        self.assertNotIn("concern", [call.kwargs["translation_key"] for call in self.issues.async_create_issue.call_args_list])

    async def test_login_left_without_a_user_is_finished(self):
        self.home([owner()], OWNER_PASSWORD | {"bob": "stale"})
        self.declare(OWNER | BOB, PASSWORDS)
        await self.start()
        self.assertEqual(self.auth.created, [("Bob", ["system-users"])])
        self.assertEqual(self.provider.passwords["bob"], "b-pass")

    def test_account_contract(self):
        accounts = load(Mock(), Provider({}), True).section
        accounts.validate(json.dumps(OWNER | {"bob": {"name": "Bob", "group": "read-only"}}).encode())
        bob = {"name": "Bob", "group": "user"}
        for document in (OWNER | {"Bob": bob}, OWNER | {"bob": {"name": "Bob", "group": "other"}}, OWNER | {"bob": {"name": "Bob"}},
                         OWNER | {"bob": bob | {"group": "owner"}}, {"bob": bob}, {}, [], None):
            content = json.dumps(document).encode()
            with self.assertRaises(accounts.InvalidData):
                accounts.validate(content)


if __name__ == "__main__":
    unittest.main()
