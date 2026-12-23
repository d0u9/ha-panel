"""Startup: give a new home its owner and complete its first-run setup."""

import asyncio

from .accounts import FILE, ITEMS, SECTION
from .contract import credentials_file, desired_folder
from .credentials import read_secret
from .features import DEFINITIONS
from .installed import has_owner
from .store import InvalidData, PanelStore, error_text
from .wanted import CREATED, EXISTING, MISSING, OWNER, Owner


async def onboard(contract, home, settings):
    """Return the owner's state and, when the first-run setup is not complete, why.

    Without a contract, and after a failure, the home's own wizard completes it.
    """
    existed, reason = await has_owner(home), ""
    if contract and not (existed and home.onboarded()):
        try:
            owner = await asyncio.to_thread(declared_owner, contract, settings)
            reason = (await home.ensure(owner)).reason
        except (OSError, ValueError) as error:
            reason = error_text(error)
    if existed:
        return EXISTING, reason
    return CREATED if await has_owner(home) else MISSING, reason


def declared_owner(contract, settings):
    accounts = ITEMS.decode(PanelStore(desired_folder(contract), DEFINITIONS).read(SECTION, FILE)[0]) or {}
    for username, account in accounts.items():
        if account["group"] == OWNER:
            password = read_secret(credentials_file(contract), f"{SECTION}/{username}")
            if not password:
                raise InvalidData("The owner's password is missing in the credentials file.")
            return Owner(username, account["name"], password, settings["language"], settings["onboarding_seconds"])
    raise InvalidData("The contract declares no owner.")
