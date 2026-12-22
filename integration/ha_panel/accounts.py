"""Keep HA's login accounts as the administrator declared them; passwords come from the credentials file."""

import asyncio
import json

from homeassistant.auth.const import GROUP_ID_ADMIN, GROUP_ID_READ_ONLY, GROUP_ID_USER
from homeassistant.auth.providers import homeassistant as auth_ha
from homeassistant.components import onboarding
from homeassistant.const import EVENT_HOMEASSISTANT_STARTED
from homeassistant.exceptions import HomeAssistantError

from .credentials import read_credentials
from .ha.issues import report_unapplied
from .store import InvalidData, Section

SECTION = "accounts"
FILE = "accounts.json"
GROUPS = {"admin": GROUP_ID_ADMIN, "read-only": GROUP_ID_READ_ONLY, "user": GROUP_ID_USER}


def valid_account(username, account):
    # HA stores user names stripped and case-folded; a name written otherwise would never match.
    return (
        isinstance(username, str)
        and username == username.strip().casefold() != ""
        and isinstance(account, dict)
        and account.keys() == {"name", "group"}
        and isinstance(account["name"], str)
        and account["group"] in GROUPS
    )


def decode_accounts(content):
    """Return {username: {"name", "group"}}."""
    try:
        document = json.loads(content)
        if isinstance(document, dict) and all(valid_account(name, account) for name, account in document.items()):
            return document
    except (ValueError, TypeError) as error:
        raise InvalidData("Invalid account configuration.") from error
    raise InvalidData("Invalid account configuration.")


def validate(content):
    decode_accounts(content)


def required_secrets(content):
    return [f"accounts/{name}" for name in decode_accounts(content)]


DEFINITION = Section(FILE, validate, default=b"{}", required_secrets=required_secrets)


class AccountPolicy:
    """Reconcile declared accounts on startup, once onboarding has created the owner, and on saves."""

    def __init__(self, hass, store, logger, credentials):
        self.hass = hass
        self.store = store
        self.logger = logger
        self.credentials = credentials
        self.lock = asyncio.Lock()

    def register(self):
        self.hass.bus.async_listen(EVENT_HOMEASSISTANT_STARTED, self.reconcile)

    async def reconcile(self, _event=None):
        if not onboarding.async_is_onboarded(self.hass):
            # An account made now would take the name onboarding gives the owner and fail it.
            onboarding.async_add_listener(self.hass, lambda: self.hass.async_create_task(self.reconcile()))
            report_unapplied(self.hass, SECTION, {"failures": [], "missing": [{"error": "Waiting for onboarding."}]})
            return
        async with self.lock:
            failures = []
            try:
                content, _, _ = await self.hass.async_add_executor_job(self.store.read, SECTION, FILE)
                declared = decode_accounts(content)
                passwords = (await self.hass.async_add_executor_job(read_credentials, self.credentials)).get(SECTION, {})
            except ValueError as error:
                declared, passwords, failures = {}, {}, [{"error": str(error)}]
            provider = auth_ha.async_get_provider(self.hass)
            users = {provider.async_get_username(user): user for user in await self.hass.auth.async_get_users()}
            await self.deactivate_undeclared(users, declared)
            for username, account in declared.items():
                try:
                    problem = await self.apply(provider, users.get(username), username, account, passwords.get(username))
                except HomeAssistantError as error:
                    problem = str(error)
                if problem:
                    failures.append({"account": username, "error": problem})
            report_unapplied(self.hass, SECTION, {"failures": failures, "missing": []})

    async def deactivate_undeclared(self, users, declared):
        # Deactivated, not deleted: history and devices stay, and declaring the account again restores it.
        for username, user in users.items():
            if username and username not in declared and user.is_active and not user.is_owner and not user.system_generated:
                await self.hass.auth.async_update_user(user, is_active=False)
                self.logger.info("Account deactivated", extra={"account": username})

    async def apply(self, provider, user, username, account, password):
        """Return "" once the account matches, else the problem."""
        if password is None:
            return "No password in the credentials file."
        group = GROUPS[account["group"]]
        if user is None:
            try:
                await provider.async_add_auth(username, password)
            except auth_ha.InvalidUser:
                # A restart between these steps leaves the login without a user; finish it.
                await provider.async_change_password(username, password)
            user = await self.hass.auth.async_create_user(account["name"], group_ids=[group])
            await self.hass.auth.async_link_user(user, await provider.async_get_or_create_credentials({"username": username}))
            self.logger.info("Account created", extra={"account": username})
            return ""
        try:
            await provider.async_validate_login(username, password)
        except auth_ha.InvalidAuth:
            await provider.async_change_password(username, password)
            self.logger.info("Account password restored", extra={"account": username})
        # The owner keeps its own group; HA's UI cannot set read-only, so an edit there is put back.
        wanted = {"name": account["name"], "is_active": True} | ({} if user.is_owner else {"group_ids": [group]})
        current = {"name": user.name, "is_active": user.is_active, "group_ids": [g.id for g in user.groups]}
        if any(current[key] != value for key, value in wanted.items()):
            await self.hass.auth.async_update_user(user, **wanted)
        return ""
