"""Resolve the account-name keyed subpage table to user IDs."""

from .wanted import Account


def resolve_users(accounts, table):
    """Return the table keyed by user ID and the account names with no user."""
    ids = {account.username: account.user_id for account in accounts}
    resolved = {ids[name]: pages for name, pages in table.items() if name in ids}
    return resolved, sorted(table.keys() - ids.keys())


async def track_users(home, table, logger, publish):
    """Call publish with the resolved table now and again whenever the home's accounts change."""

    async def refresh():
        resolved, unknown = resolve_users(await home.read(Account), table)
        if unknown:
            # Unlisted accounts see the contact-admin page until their user exists.
            logger.warning("Panel accounts have no HA user", extra={"count": len(unknown)})
        await publish(resolved)

    home.watch((Account,), refresh)
    await refresh()
