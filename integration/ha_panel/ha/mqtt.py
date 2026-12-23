"""The MQTT broker connection, set through Home Assistant's own config and options flows."""

from homeassistant.config_entries import SOURCE_RECONFIGURE, SOURCE_USER

from ..wanted import APPLIED, BROKER_CERTIFICATE_CHOICES, BROKER_OPTIONS, BROKER_SECRETS, BROKER_SETTINGS, FAILED, Broker, ExistingBroker, Outcome
from .flows import drive, on_entries
from .kind import Kind

DOMAIN = "mqtt"


def form_reply(schema, fields):
    """Pick the form's fields from fields; a section (a field whose value has its own schema) gets a nested reply."""
    reply = {}
    for key, value in schema.schema.items():
        name = str(key)
        inner = getattr(getattr(value, "schema", None), "schema", None)
        if isinstance(inner, dict):
            reply[name] = form_reply(value.schema, fields)
        elif name in fields:
            reply[name] = fields[name]
    return reply


def form_fields(fields):
    """The broker form asks for certificate choices, not the entry's certificate value."""
    values = {key: value for key, value in fields.items() if key != "certificate"}
    values["set_ca_cert"] = "auto" if fields.get("certificate") == "auto" else "off"
    values["set_client_cert"] = bool(fields.get("client_cert") and fields.get("client_key"))
    return values


def answer(fields, route):
    def respond(result):
        if result["type"] == "menu":
            return {"next_step_id": route} if route in result.get("menu_options", ()) else None
        schema = result.get("data_schema")
        return fields if schema is None else form_reply(schema, fields)
    return respond


def stored(entry):
    return dict(entry.data) | dict(entry.options) if entry else {}


def matches(existing, requested):
    return all(existing.get(key) == value or (key in BROKER_SECRETS and not existing.get(key) and not value)
               for key, value in requested.items())


def requested_fields(existing, broker):
    """The declared settings and secrets, with every stored secret that is not declared emptied."""
    fields = broker.settings | broker.secrets
    stale = {key for key in BROKER_SECRETS - fields.keys() if existing.get(key)}
    return fields | {key: {} if key == "ws_headers" else "" for key in stale}


async def ensure_broker(hass, broker):
    entries = hass.config_entries.async_entries(DOMAIN)
    if len(entries) > 1:
        return Outcome(FAILED, "Multiple MQTT entries; no unique target.")
    entry = next(iter(entries), None)
    fields = requested_fields(stored(entry), broker)
    if not entry or not matches(stored(entry), fields):
        outcome = await connect(hass, entry, fields)
        if outcome.state != APPLIED:
            return Outcome(FAILED, f"MQTT broker configuration flow failed: {outcome.reason}")
        entry = next(iter(hass.config_entries.async_entries(DOMAIN)), None)
    if entry is None:
        return Outcome(FAILED, "MQTT configuration flow did not create an entry.")
    if not matches(stored(entry), fields):
        return Outcome(FAILED, "MQTT broker configuration did not match the declaration.")
    return await set_options(hass, entry, broker.options) or connection(entry)


async def connect(hass, entry, fields):
    context = {"source": SOURCE_RECONFIGURE, "entry_id": entry.entry_id} if entry else {"source": SOURCE_USER}
    result = await hass.config_entries.flow.async_init(DOMAIN, context=context)
    return await drive(hass, result, answer(form_fields(fields), "broker"), own=True, done=("reconfigure_successful",))


async def set_options(hass, entry, options):
    if all(stored(entry).get(key) == value for key, value in options.items()):
        return None
    manager = hass.config_entries.options
    result = await manager.async_init(entry.entry_id)
    outcome = await drive(hass, result, answer(options, "options"), own=True, done=(), manager=manager)
    if outcome.state != APPLIED:
        return Outcome(FAILED, "MQTT options flow failed.")
    if any(stored(entry).get(key) != value for key, value in options.items()):
        return Outcome(FAILED, "MQTT options did not match the declaration.")
    return None


def connection(entry):
    state = getattr(entry.state, "value", entry.state)
    return Outcome(FAILED, "MQTT broker connection failed.") if state in ("setup_error", "setup_retry") else None


def current_broker(hass):
    """The one broker connection; none when it is missing or not unique."""
    entries = hass.config_entries.async_entries(DOMAIN)
    data = stored(entries[0]) if len(entries) == 1 else {}
    if "broker" not in data:
        return []
    secrets = {key for key in BROKER_SECRETS if data.get(key)}
    if data.get("certificate") in BROKER_CERTIFICATE_CHOICES:
        secrets.discard("certificate")
    return [ExistingBroker({key: data[key] for key in BROKER_SETTINGS - secrets if key in data},
                           {key: data[key] for key in BROKER_OPTIONS if key in data},
                           frozenset(secrets), frozenset(data.keys() - BROKER_SETTINGS - BROKER_OPTIONS - BROKER_SECRETS))]


KINDS = {Broker: Kind(on_entries((DOMAIN,)), ensure_broker, current=current_broker)}
