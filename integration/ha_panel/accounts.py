"""Keep the login accounts as the administrator declared them; passwords come from the credentials file."""

import asyncio
import json

from .credentials import read_credentials
from .store import InvalidData, Section
from .wanted import FAILED, GROUPS, Account, ClosedAccount

SECTION = "accounts"
FILE = "accounts.json"


def valid_account(username, account):
    # Home Assistant stores user names stripped and case-folded; a name written otherwise would never match.
    return (
        isinstance(username, str)
        and username == username.strip().casefold() != ""
        and isinstance(account, dict)
        and account.keys() == {"name", "group"}
        and isinstance(account["name"], str)
        and account["group"] in GROUPS
    )


def decode_accounts(content):
    """Return {username: {"name", "group"}}, or None when there is no list, so accounts are not managed."""
    try:
        document = json.loads(content)
        if document is None:
            return None
        if isinstance(document, dict) and all(valid_account(name, account) for name, account in document.items()):
            return document
    except (ValueError, TypeError) as error:
        raise InvalidData("Invalid account configuration.") from error
    raise InvalidData("Invalid account configuration.")


def validate(content):
    decode_accounts(content)


def required_secrets(content):
    return [f"accounts/{name}" for name in decode_accounts(content) or ()]


# An empty list closes every account but the owner's, so a missing one must not read as empty.
DEFINITION = Section(FILE, validate, default=b"null", required_secrets=required_secrets)


class AccountPolicy:
    """Reconcile declared accounts on startup, once onboarding has created the owner, and on saves."""

    def __init__(self, home, store, logger, credentials):
        self.home = home
        self.store = store
        self.logger = logger
        self.credentials = credentials
        self.lock = asyncio.Lock()

    def register(self):
        # Edits made in Home Assistant stay until the next start or save.
        self.home.watch((), self.reconcile)

    async def reconcile(self):
        async with self.lock:
            try:
                content, _, _ = await asyncio.to_thread(self.store.read, SECTION, FILE)
                declared = decode_accounts(content)
                passwords = (await asyncio.to_thread(read_credentials, self.credentials)).get(SECTION, {})
            except ValueError as error:
                # Nothing is known to be undeclared, so no account is touched.
                self.home.report(SECTION, [{"error": str(error)}])
                return
            if declared is None:
                self.home.report(SECTION, [])
                return
            failures = []
            wanted = [ClosedAccount(account.username) for account in await self.home.read(Account) if account.managed and account.username not in declared]
            for username, account in declared.items():
                if username in passwords:
                    wanted.append(Account(username, account["name"], account["group"], passwords[username]))
                else:
                    failures.append({"account": username, "error": "No password in the credentials file."})
            for account in wanted:
                outcome = await self.home.ensure(account)
                if outcome.state == FAILED:
                    failures.append({"account": account.username, "error": outcome.reason})
                elif outcome.change:
                    # Without the name: logs hold no personal data, and Home Assistant shows the accounts.
                    self.logger.info("Account changed", extra={"change": outcome.change})
            self.home.report(SECTION, failures)
