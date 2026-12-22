"""Login accounts in Home Assistant's user list and its own password provider."""

from homeassistant.auth import EVENT_USER_ADDED, EVENT_USER_REMOVED, EVENT_USER_UPDATED
from homeassistant.auth.const import GROUP_ID_ADMIN, GROUP_ID_READ_ONLY, GROUP_ID_USER
from homeassistant.auth.providers import homeassistant as auth_ha
from homeassistant.components import onboarding

from ..wanted import APPLIED, WAITING, Account, ClosedAccount, ExistingAccount, Outcome
from .kind import Kind, on_events

CHANGES = on_events(EVENT_USER_ADDED, EVENT_USER_UPDATED, EVENT_USER_REMOVED)
GROUP_IDS = {"admin": GROUP_ID_ADMIN, "read-only": GROUP_ID_READ_ONLY, "user": GROUP_ID_USER}


def after_onboarding(hass, run):
    """Call run() once the first-run setup is complete; does nothing when it already is."""
    if not onboarding.async_is_onboarded(hass):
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
    return [ExistingAccount(username, user.id, managed(own, user)) for username, own, user in await logins(hass)]


async def ensure_account(hass, account):
    if not onboarding.async_is_onboarded(hass):
        # An account made now would take the name onboarding gives the owner and fail it.
        return Outcome(WAITING, "Waiting for onboarding.")
    provider = auth_ha.async_get_provider(hass)
    user = next((user for username, own, user in await logins(hass) if own and username == account.username), None)
    if user is None:
        await create_account(hass, provider, account)
        return Outcome(APPLIED, change="created")
    restored = await restore_password(provider, account)
    # Home Assistant's UI cannot set read-only, so an edit there is put back.
    wanted = {"name": account.name, "is_active": True} | ({} if user.is_owner else {"group_ids": [GROUP_IDS[account.group]]})
    current = {"name": user.name, "is_active": user.is_active, "group_ids": [group.id for group in user.groups]}
    if any(current[key] != value for key, value in wanted.items()):
        await hass.auth.async_update_user(user, **wanted)
    return Outcome(APPLIED, change="password restored") if restored else None


async def create_account(hass, provider, account):
    try:
        await provider.async_add_auth(account.username, account.password)
    except auth_ha.InvalidUser:
        # A restart between these steps leaves the login without a user; finish it.
        await provider.async_change_password(account.username, account.password)
    user = await hass.auth.async_create_user(account.name, group_ids=[GROUP_IDS[account.group]])
    await hass.auth.async_link_user(user, await provider.async_get_or_create_credentials({"username": account.username}))


async def restore_password(provider, account):
    """Return whether the password had to be put back."""
    try:
        await provider.async_validate_login(account.username, account.password)
    except auth_ha.InvalidAuth:
        await provider.async_change_password(account.username, account.password)
        return True
    return False


async def close_account(hass, account):
    if not onboarding.async_is_onboarded(hass):
        return Outcome(WAITING, "Waiting for onboarding.")
    users = [user for username, own, user in await logins(hass) if username == account.username and managed(own, user) and user.is_active]
    for user in users:
        await hass.auth.async_update_user(user, is_active=False)
    return Outcome(APPLIED, change="deactivated") if users else None


KINDS = {
    Account: Kind(CHANGES, ensure_account, read_accounts),
    ClosedAccount: Kind(CHANGES, close_account),
}
