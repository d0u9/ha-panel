"""Login accounts in Home Assistant's user list and its own password provider."""

import asyncio

from homeassistant.auth import EVENT_USER_ADDED, EVENT_USER_REMOVED, EVENT_USER_UPDATED
from homeassistant.auth.const import GROUP_ID_ADMIN, GROUP_ID_READ_ONLY, GROUP_ID_USER
from homeassistant.auth.providers import homeassistant as auth_ha
from homeassistant.components import onboarding

from ..wanted import APPLIED, OWNER, REFUSED, WAITING, Account, ExistingAccount, Outcome
from .issues import DOMAIN
from .kind import Kind, on_events

CHANGES = on_events(EVENT_USER_ADDED, EVENT_USER_UPDATED, EVENT_USER_REMOVED)
GROUP_IDS = {"admin": GROUP_ID_ADMIN, "read-only": GROUP_ID_READ_ONLY, "user": GROUP_ID_USER}


def onboarded(hass):
    return onboarding.async_is_onboarded(hass)


def after_onboarding(hass, run):
    """Call run() once the first-run setup is complete; does nothing when it already is."""
    if not onboarded(hass):
        onboarding.async_add_listener(hass, run)


async def logins(hass):
    """Return (username, whether the password is Home Assistant's own, user) for every login."""
    return [
        (credential.data["username"], credential.auth_provider_type == "homeassistant", user)
        for user in await hass.auth.async_get_users()
        for credential in user.credentials
        if "username" in credential.data
    ]


def managed(own, user):
    return own and not user.is_owner and not user.system_generated


async def read_accounts(hass):
    return [ExistingAccount(username, user.id, managed(own, user), user.is_owner) for username, own, user in await logins(hass)]


async def look_account(hass, account):
    """Return the login as Home Assistant has it, or None when it has none that may sign in."""
    for username, own, user in await logins(hass):
        if own and username == account.username and user.is_active:
            return Account(username, user.name or "", group_name(user), "")
    return None


def group_name(user):
    groups = {group.id for group in user.groups}
    if user.is_owner:
        return OWNER
    # One of several groups is enough to be an administrator.
    return "admin" if GROUP_ID_ADMIN in groups else next((name for name, group in GROUP_IDS.items() if groups == {group}), None)


async def ensure_account(hass, account):
    provider = auth_ha.async_get_provider(hass)
    user = next((user for username, own, user in await logins(hass) if own and username == account.username), None)
    if not any(user.is_owner for user in await hass.auth.async_get_users()):
        # Home Assistant makes its first user the owner, whoever that is.
        return Outcome(WAITING, "Waiting for the owner.")
    if account.group == OWNER and not (user and user.is_owner):
        # Never transferred: one wrong line would hand the home to someone else.
        return Outcome(REFUSED, "Home Assistant has another owner.")
    if user is None:
        await create_account(hass, provider, account)
        return Outcome(APPLIED, change="created")
    fields = account.fields
    restored = (fields is None or "password" in fields) and await restore_password(provider, account)
    wanted = {"name": account.name} if fields is None or "name" in fields else {}
    if not user.is_owner:
        wanted |= {"is_active": True} if fields is None else {}
        wanted |= {"group_ids": [GROUP_IDS[account.group]]} if fields is None or "group" in fields else {}
    current = {"name": user.name, "is_active": user.is_active, "group_ids": [group.id for group in user.groups]}
    changed = {key: value for key, value in wanted.items() if current[key] != value}
    if changed:
        await hass.auth.async_update_user(user, **changed)
    return Outcome(APPLIED, change="updated") if restored or changed else None


async def create_account(hass, provider, account):
    """Make the user first: at sign-in Home Assistant makes a user of its own, an administrator, for a password that has none."""
    user = await hass.auth.async_create_user(account.name, group_ids=[GROUP_IDS[account.group]])
    await hass.auth.async_link_user(user, await provider.async_get_or_create_credentials({"username": account.username}))
    # A password is saved at once, a user one second after the last change.
    await asyncio.sleep(hass.data[DOMAIN]["user_save_seconds"])
    if not hass.is_stopping:
        await restore_password(provider, account)


async def restore_password(provider, account):
    """Return whether the password had to be put back."""
    try:
        await provider.async_validate_login(account.username, account.password)
    except auth_ha.InvalidAuth:
        try:
            await provider.async_change_password(account.username, account.password)
        except auth_ha.InvalidUser:
            await provider.async_add_auth(account.username, account.password)
        return True
    return False


async def unfinished_account(hass, account):
    """Whether the password works but has no user. An account deleted in Home Assistant has no password either."""
    if any(own and username == account.username for username, own, _ in await logins(hass)):
        return False
    try:
        await auth_ha.async_get_provider(hass).async_validate_login(account.username, account.password)
    except auth_ha.InvalidAuth:
        return False
    return True


async def close_account(hass, account):
    users = [user for username, own, user in await logins(hass) if username == account.username and managed(own, user) and user.is_active]
    for user in users:
        await hass.auth.async_update_user(user, is_active=False)
    return Outcome(APPLIED, change="deactivated") if users else None


KINDS = {
    Account: Kind(CHANGES, ensure_account, read_accounts, look=look_account, drop=close_account, unfinished=unfinished_account, after_onboarding=True),
}
