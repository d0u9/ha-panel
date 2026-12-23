"""What the panel asks of the home it runs in, in the panel's own terms."""

from pathlib import Path
import re
from typing import NamedTuple

APPLIED, WAITING, FAILED = "applied", "waiting", "failed"


class Outcome(NamedTuple):
    """How far a wanted object is: applied, waiting for something to appear, or failed."""

    state: str
    # Why it is not applied.
    reason: str = ""
    # What was done to apply it, where that is worth a log record.
    change: str = ""


def valid_entity_id(value):
    """Whether this can name an entity of the home."""
    return isinstance(value, str) and len(value) <= 255 and re.fullmatch(r"[a-z0-9_]+\.[a-z0-9_]+", value) is not None


def valid_port(value):
    return type(value) is int and 0 < value < 65536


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


class ConnectedDevice(NamedTuple):
    """A device one of the home's integrations talks to, found by its lower-case MAC; settings are the declared ones."""

    integration: str
    mac: str
    settings: dict
    secret: str | None = None


class ExistingDevice(NamedTuple):
    """A device an integration talks to; keyed says whether the home holds an encryption key for it."""

    integration: str
    mac: str
    keyed: bool


BROKER_SETTINGS = {"broker", "port", "username", "client_id", "keepalive", "protocol", "transport",
                   "tls_insecure", "tls_version", "ws_path", "use_tls", "certificate"}
# The values of the certificate setting that are a choice; any other is the certificate itself, a secret.
BROKER_CERTIFICATE_CHOICES = (None, "", "auto", "off")
BROKER_OPTIONS = {"discovery", "discovery_prefix", "discovery_qos", "birth_message", "will_message"}
BROKER_SECRETS = {"password", "client_cert", "client_key", "client_key_password", "ws_headers", "ca_cert", "certificate"}


class Broker(NamedTuple):
    """The home's one MQTT broker connection; a secret not given is cleared."""

    settings: dict
    options: dict
    secrets: dict


class ExistingBroker(NamedTuple):
    """The current broker connection: the names of its secrets, and of fields the panel does not know."""

    settings: dict
    options: dict
    secrets: frozenset
    unknown: frozenset


class Proxy(NamedTuple):
    """The reverse proxy settings of the home's own web server; settings holds the declared ones."""

    settings: dict


class LoadedDocument(NamedTuple):
    """One of the home's own YAML documents, in use as its file is now."""

    name: str


class ExistingDocument(NamedTuple):
    """A YAML document the home keeps: its file and the type of its content."""

    name: str
    file: Path
    shape: type
