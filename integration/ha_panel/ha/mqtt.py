"""The MQTT broker connection, set through Home Assistant's own config and options flows."""

import json

from homeassistant.config_entries import SOURCE_RECONFIGURE, SOURCE_USER

from ..wanted import APPLIED, BROKER_MESSAGES, BROKER_OPTIONS, BROKER_SECRETS, BROKER_SETTINGS, FAILED, SYSTEM_CERTIFICATES, Broker, Outcome
from .flows import drive, on_entries
from .kind import Kind

DOMAIN = "mqtt"
# Home Assistant takes a certificate as an upload, which it stores, or as a file; one replaces the other.
FILES = {"certificate": "certificate_file", "client_cert": "client_cert_file", "client_key": "client_key_file"}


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
    """The broker form asks which certificates to use and keeps the stored ones; it takes no certificate as text."""
    values = {key: value for key, value in fields.items() if key not in FILES}
    certificate = fields.get("certificate")
    values["set_ca_cert"] = "auto" if certificate == SYSTEM_CERTIFICATES else "custom" if certificate or fields.get("certificate_file") else "off"
    values["set_client_cert"] = all(fields.get(name) or fields.get(FILES[name]) for name in ("client_cert", "client_key"))
    if "ws_headers" in values:
        values["ws_headers"] = json.dumps(values["ws_headers"])
    return values


def option_fields(options):
    """The options form has a field for each part of a message, and one for whether there is one."""
    values = {key: value for key, value in options.items() if key not in BROKER_MESSAGES}
    for key in BROKER_MESSAGES & options.keys():
        name = key.removesuffix("_message")
        values |= {f"{name}_enable": bool(options[key])} | {f"{name}_{part}": value for part, value in options[key].items()}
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


def lacking(entry, values):
    """The values the entry does not have; Home Assistant fills in what a message leaves out."""
    existing = stored(entry)
    whole = {key: existing[key] | value if value and key in BROKER_MESSAGES and existing.get(key) else value for key, value in values.items()}
    return {key: values[key] for key, value in whole.items() if existing.get(key) != value}


async def ensure_broker(hass, broker):
    entries = hass.config_entries.async_entries(DOMAIN)
    if len(entries) > 1:
        return Outcome(FAILED, "Multiple MQTT entries; no unique target.")
    entry = next(iter(entries), None)
    names = broker.fields if entry else None
    values, options = ({key: value for key, value in declared.items() if names is None or key in names}
                       for declared in (broker.settings | broker.secrets, broker.options))
    cleared = [key for key in (names or frozenset()) - values.keys() - BROKER_OPTIONS if stored(entry).get(key)]
    changed = bool(cleared or lacking(entry, values))
    if changed:
        outcome = await connect(hass, entry, values, cleared)
        if outcome.state != APPLIED:
            return outcome
    current = next(iter(hass.config_entries.async_entries(DOMAIN)), None)
    if current is None:
        return Outcome(FAILED, "MQTT configuration flow did not create an entry.")
    if lacking(current, values) or any(stored(current).get(key) for key in cleared):
        return Outcome(FAILED, "MQTT broker configuration did not match the declaration.")
    if lacking(current, options):
        changed = True
        outcome = await set_options(hass, current, options)
        if outcome.state != APPLIED:
            return outcome
    return Outcome(APPLIED, change=("updated" if entry else "created") if changed else "")


async def connect(hass, entry, values, cleared):
    """Set these values; the form replaces everything, so it also gets what stays."""
    if any(name in FILES and value != SYSTEM_CERTIFICATES for name, value in lacking(entry, values).items()):
        return Outcome(FAILED, "Home Assistant takes a certificate only by upload or as a file.")
    replaced = {other for pair in FILES.items() for name, other in (pair, pair[::-1]) if name in values}
    fields = {key: value for key, value in stored(entry).items() if key not in replaced.union(cleared)} | values
    if "password" in cleared:
        # Without one the form keeps the stored password.
        fields["password"] = ""
    context = {"source": SOURCE_RECONFIGURE, "entry_id": entry.entry_id} if entry else {"source": SOURCE_USER}
    result = await hass.config_entries.flow.async_init(DOMAIN, context=context)
    outcome = await drive(hass, result, answer(form_fields(fields), "broker"), own=True, done=("reconfigure_successful",))
    return outcome if outcome.state == APPLIED else Outcome(FAILED, f"MQTT broker configuration flow failed: {outcome.reason}")


async def set_options(hass, entry, options):
    """The form's own defaults are the options in use, so those that are not given stay."""
    manager = hass.config_entries.options
    result = await manager.async_init(entry.entry_id)
    outcome = await drive(hass, result, answer(option_fields(options), "options"), own=True, done=(), manager=manager)
    if outcome.state != APPLIED:
        return Outcome(FAILED, f"MQTT options flow failed: {outcome.reason}")
    return Outcome(FAILED, "MQTT options did not match the declaration.") if lacking(entry, options) else outcome


async def look_broker(hass, broker):
    """Return the one connection with the names of its secrets; nothing when it is missing or not unique."""
    entries = hass.config_entries.async_entries(DOMAIN)
    data = stored(entries[0]) if len(entries) == 1 else {}
    if "broker" not in data:
        return None
    secrets = {key for key in BROKER_SECRETS if data.get(key)}
    if data.get("certificate") == SYSTEM_CERTIFICATES:
        secrets.discard("certificate")
    # A setting it does not have is given as None: it may have been cleared there.
    return Broker({key: None if key in secrets else data.get(key) for key in sorted(BROKER_SETTINGS)}, {key: data.get(key) for key in sorted(BROKER_OPTIONS)},
                  dict.fromkeys(secrets), unknown=frozenset(data.keys() - BROKER_SETTINGS - BROKER_OPTIONS - BROKER_SECRETS))


async def drop_broker(hass, _broker):
    entries = hass.config_entries.async_entries(DOMAIN)
    if len(entries) > 1:
        return Outcome(FAILED, "Multiple MQTT entries; no unique target.")
    for entry in entries:
        await hass.config_entries.async_remove(entry.entry_id)
    return Outcome(APPLIED, change="removed") if entries else None


KINDS = {Broker: Kind(on_entries((DOMAIN,)), ensure_broker, look=look_broker, drop=drop_broker)}
