"""What the panel asks of the home it runs in, in the panel's own terms."""

from typing import NamedTuple

APPLIED, WAITING, FAILED = "applied", "waiting", "failed"


class Outcome(NamedTuple):
    """How far a wanted object is: applied, waiting for something to appear, or failed."""

    state: str
    # Why it is not applied.
    reason: str = ""
    # What was done to apply it, where that is worth a log record.
    change: str = ""


class Area(NamedTuple):
    id: str
    name: str
    icon: str | None = None


class Label(NamedTuple):
    id: str
    name: str
    icon: str | None = None


class Device(NamedTuple):
    """A device found by one identifier or connection pair; settings holds only what was declared."""

    ref: dict
    settings: dict


class EntitySetting(NamedTuple):
    """One setting of the entity a reference names; settings are independent, so one can fail alone."""

    ref: dict
    field: str
    value: str | list | None


GROUPS = ("admin", "read-only", "user")


class Account(NamedTuple):
    """A login that can sign in with this password; the owner keeps its own group."""

    username: str
    name: str
    group: str
    password: str


class ClosedAccount(NamedTuple):
    """A login that cannot sign in; it is not deleted, so asking for the Account again restores it."""

    username: str


class ExistingAccount(NamedTuple):
    """A login the home has; managed says whether the panel may close it."""

    username: str
    user_id: str
    managed: bool
