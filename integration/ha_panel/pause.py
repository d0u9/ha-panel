"""Write nothing to a home on a release this panel was not tested on, until an administrator accepts it."""

import asyncio

from .installed import has_owner


async def starts_paused(home, store, release):
    """Whether this start leaves the home alone; a new home accepts the release it was made with.

    It has no edits to lose, and without the proxy settings its administrator may be unable to sign in.
    """
    if release.known:
        return False
    try:
        if not await has_owner(home) or not (home.onboarded() or store.has_record()):
            await asyncio.to_thread(store.accept_release, release.series)
            return False
        return await asyncio.to_thread(store.accepted_release) != release.series
    except (OSError, ValueError):
        # The comparison with the contract meets the same record next and reports it.
        return True


async def accept(store, release, runner, logger):
    """Take up the work on this release from now on; return whether that could be saved."""
    try:
        await asyncio.to_thread(store.accept_release, release.series)
    except (OSError, ValueError) as error:
        logger.warning("Release not accepted", extra={"release": release.series, "error": type(error).__name__})
        return False
    logger.info("Release accepted", extra={"release": release.series})
    runner.resume()
    return True
