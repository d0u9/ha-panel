"""What the panel asks of the home it runs in, in the panel's own terms."""

from pathlib import Path
import re
from typing import NamedTuple

APPLIED, WAITING, FAILED = "applied", "waiting", "failed"
# Not tried again until its declaration changes.
REFUSED = "refused"

# What a start finds of the home's owner.
CREATED, EXISTING, MISSING = "created", "existing", "missing"


class Outcome(NamedTuple):
    """How far a wanted object is: applied, waiting for something to appear, failed or refused."""

    state: str
    # Why it is not applied.
    reason: str = ""
    # What was done to apply it, where that is worth a log record.
    change: str = ""


class Release(NamedTuple):
    """The home's release series, and those this panel release was tested on."""

    series: str
    tested: tuple

    @property
    def known(self):
        return self.series in self.tested


def valid_entity_id(value):
    """Whether this can name an entity of the home."""
    return isinstance(value, str) and len(value) <= 255 and re.fullmatch(r"[a-z0-9_]+\.[a-z0-9_]+", value) is not None


def starts_with_secret(unique_id):
    """Whether an entity's unique ID starts with a phone's webhook ID, which must not leave the home."""
    return re.match(r"[0-9a-f]{64}_", unique_id) is not None


def valid_mac(value):
    """Whether this is a MAC address as the panel writes it, in lower case."""
    return isinstance(value, str) and re.fullmatch(r"([0-9a-f]{2}:){5}[0-9a-f]{2}", value) is not None


def valid_port(value):
    return type(value) is int and 0 < value < 65536


class Area(NamedTuple):
    """An area; fields names what to set on one the home already has; None means everything."""

    id: str
    name: str
    icon: str | None = None
    fields: frozenset | None = None


class Label(NamedTuple):
    """A label; fields as for an Area."""

    id: str
    name: str
    icon: str | None = None
    fields: frozenset | None = None
    # A color of the home's theme by its name, or written as #rrggbb.
    color: str | None = None


class Device(NamedTuple):
    """A device found by one identifier or connection pair; settings holds what to set, None for the home's default."""

    ref: dict
    settings: dict
    # The other references that name it, when this is what the home has.
    others: tuple = ()


class EntitySetting(NamedTuple):
    """One setting of the entity a reference names; settings are independent, so one can fail alone."""

    ref: dict
    field: str
    value: str | list | None
    # Whether the home has the entity, when this is what it has.
    known: bool = True


OWNER = "owner"
GROUPS = (OWNER, "admin", "read-only", "user")


class Account(NamedTuple):
    """A login that can sign in with this password; the owner keeps its own group.

    fields names what to set on a login the home already has, "password" included; None sets everything and lets it sign in.
    """

    username: str
    name: str
    group: str
    password: str
    fields: frozenset | None = None


class Owner(NamedTuple):
    """The first account of a new home, with its first-run setup complete; that may take so many seconds."""

    username: str
    name: str
    password: str
    # Of the names of the areas the home makes; each user chooses the language of the interface.
    language: str
    seconds: float


class ExistingAccount(NamedTuple):
    """A login the home has; managed says whether the panel may close it, owner whether it is the home's owner."""

    username: str
    user_id: str
    managed: bool
    owner: bool


class ConnectedDevice(NamedTuple):
    """A device one of the home's integrations talks to, found by its lower-case MAC; settings are the declared ones."""

    integration: str
    mac: str
    settings: dict
    secret: str | None = None
    # What to set on a device the home is connected to already, "secret" included; None sets everything.
    fields: frozenset | None = None
    # What the home calls it, and the options it has for it that the panel does not know, so that no export has them.
    title: str = ""
    left_out: tuple = ()

    def sets(self, *fields):
        return self.fields is None or not self.fields.isdisjoint(fields)


# How a Bluetooth proxy listens; the first is the home's default.
SCANNING_MODES = ("auto", "active", "passive")

BROKER_SETTINGS = {"broker", "port", "username", "client_id", "keepalive", "protocol", "transport", "tls_insecure", "ws_path",
                   "certificate", "certificate_file", "client_cert_file", "client_key_file"}
# The certificate setting that is a choice, the system's own authorities; any other is the certificate itself, a secret.
SYSTEM_CERTIFICATES = "auto"
# What the home publishes when it connects or is lost: topic, payload, qos and retain; an empty message is none.
BROKER_MESSAGES = {"birth_message", "will_message"}
BROKER_OPTIONS = {"discovery", "discovery_prefix", "discovery_qos"} | BROKER_MESSAGES
BROKER_SECRETS = {"password", "ws_headers", "certificate", "client_cert", "client_key"}


class Broker(NamedTuple):
    """The home's one MQTT broker connection, with every declared setting, option and secret."""

    settings: dict
    options: dict
    secrets: dict
    # What to set on a connection the home already has, None everything; one no longer declared is cleared, but an option stays.
    fields: frozenset | None = None
    # Names of stored fields the panel does not know, when this is what the home has; its secrets then have no values.
    unknown: frozenset = frozenset()


class MatterServer(NamedTuple):
    """The home's one connection to a Matter Server, which pairs the Matter devices and keeps their keys."""

    url: str


class Proxy(NamedTuple):
    """The reverse proxy settings of the home's own web server; settings holds the declared ones."""

    settings: dict


class Switched(NamedTuple):
    """An entity that is on or off, switched for this user, who must be allowed to control it."""

    entity_id: str
    on: bool
    user_id: str


class LoadedDocument(NamedTuple):
    """One of the home's own YAML documents, in use as its file is now."""

    name: str


class ExistingDocument(NamedTuple):
    """A YAML document the home keeps, and its file."""

    name: str
    file: Path
