"""Resolve the account-name keyed subpage table to HA user IDs."""


async def async_resolve_users(hass, table):
    """Return the table keyed by user ID and the account names with no HA user."""
    ids = {
        credential.data["username"]: user.id
        for user in await hass.auth.async_get_users()
        for credential in user.credentials
        if "username" in credential.data
    }
    resolved = {ids[name]: pages for name, pages in table.items() if name in ids}
    return resolved, sorted(table.keys() - ids.keys())
