"""Resolve the account-name keyed subpage table to HA user IDs."""

from homeassistant.auth import EVENT_USER_ADDED, EVENT_USER_REMOVED, EVENT_USER_UPDATED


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


async def async_track_users(hass, table, logger, publish):
    """Call publish with the resolved table now and again whenever HA's users change."""

    async def refresh(_event=None):
        resolved, unknown = await async_resolve_users(hass, table)
        if unknown:
            # Unlisted accounts see the contact-admin page until their HA user exists.
            logger.warning("Panel accounts have no HA user", extra={"accounts": unknown})
        await publish(resolved)

    for event in (EVENT_USER_ADDED, EVENT_USER_UPDATED, EVENT_USER_REMOVED):
        hass.bus.async_listen(event, refresh)
    await refresh()
