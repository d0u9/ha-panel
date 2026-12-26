"""The login accounts an administrator declares; passwords come from the credentials file."""

import json

from .items import Items, item_changes
from .store import InvalidData, Section
from .wanted import GROUPS, OWNER, Account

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
        valid = isinstance(document, dict) and all(valid_account(name, account) for name, account in document.items())
    except (ValueError, TypeError) as error:
        raise InvalidData("Invalid account configuration.") from error
    if not valid:
        raise InvalidData("Invalid account configuration.")
    owners = sum(account["group"] == OWNER for account in document.values())
    if owners != 1:
        raise InvalidData(f"Exactly one account must have the group {OWNER}, found {owners}.")
    return document


def validate(content):
    if decode_accounts(content) is None:
        raise InvalidData("The document declares no accounts.")


def encode(accounts):
    return json.dumps(accounts).encode()


def wanted(change, secrets):
    item = change.item
    fields = None if change.before is None else change.fields | ({"password"} if change.secret else set())
    return Account(change.key, item["name"], item["group"], secrets.get(f"{SECTION}/{change.key}", ""), fields)


def fields(account):
    # A group the panel has no name for is left out.
    return {"name": account.name} | ({"group": account.group} if account.group else {})


def concern(declared, account):
    """More rights than declared: given in Home Assistant, or by its sign-in to a password that had no user."""
    if account.group == "admin" and declared["group"] not in (OWNER, "admin"):
        return {"error": f"Is an administrator, but is declared as {declared['group']}."}
    return None


ITEMS = Items(decode_accounts, encode, item_changes, wanted, fields, (Account,), secrets=lambda username, _account: {f"{SECTION}/{username}": True}, concern=concern)
# Without a list no account is managed.
DEFINITION = Section(FILE, validate, default=b"null", required=True, items=ITEMS)
