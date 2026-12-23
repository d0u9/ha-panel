"""Tell the configuration repository that this installation is no longer new."""

import asyncio

from .wanted import Account


async def has_owner(home):
    return any(account.owner for account in await home.read(Account))


async def start_anew(home, store):
    """Forget what was applied while the home has no owner: it is new or was reset.

    Before onboarding creates one: a start cut off after that would take the earlier record for this home's.
    """
    if not await has_owner(home):
        try:
            await asyncio.to_thread(store.forget_items)
        except (OSError, ValueError):
            # The comparison with the contract meets the same record next and reports it.
            return


async def mark_installed(home, store, logger):
    """Create the store's record once the home has an owner, now or when onboarding creates one."""

    async def mark():
        if await has_owner(home):
            try:
                await asyncio.to_thread(store.create_record)
            except OSError as error:
                logger.warning("Installation record not created", extra={"error": type(error).__name__})

    home.watch((Account,), mark)
    await mark()
