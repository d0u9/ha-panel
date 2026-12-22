"""What the panel asks of the home it runs in, in the panel's own terms."""

from typing import NamedTuple

APPLIED, WAITING, FAILED = "applied", "waiting", "failed"


class Outcome(NamedTuple):
    """How far a wanted object is: applied, waiting for something to appear, or failed."""

    state: str
    reason: str = ""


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
