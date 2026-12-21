"""MQTT configuration form declarations and credential references."""

import json

from homeassistant.config_entries import SOURCE_RECONFIGURE, SOURCE_USER

from .flows import drive
from .store import InvalidData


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


class Mqtt:
    domain = "mqtt"
    broker_fields = {"broker", "port", "username", "client_id", "keepalive", "protocol", "transport",
                     "tls_insecure", "tls_version", "ws_path", "use_tls", "certificate"}
    option_fields = {"discovery", "discovery_prefix", "discovery_qos", "birth_message", "will_message"}
    secret_fields = {"password", "client_cert", "client_key", "client_key_password", "ws_headers", "ca_cert", "certificate"}

    def valid(self, declaration):
        if not isinstance(declaration, dict) or set(declaration) != {"steps", "secrets"}:
            return False
        steps, secrets = declaration["steps"], declaration["secrets"]
        if not isinstance(steps, dict) or "broker" not in steps or not set(steps) <= {"broker", "options"}:
            return False
        if not isinstance(secrets, list) or any(not isinstance(key, str) or key not in self.secret_fields for key in secrets):
            return False
        broker, options = steps["broker"], steps.get("options", {})
        return (isinstance(broker, dict) and set(broker) <= self.broker_fields
                and isinstance(options, dict) and set(options) <= self.option_fields
                and broker.get("certificate") in (None, "", "auto", "off")
                and not set(broker).intersection(secrets)
                and isinstance(broker.get("broker"), str) and bool(broker["broker"])
                and ("port" not in broker or type(broker["port"]) is int and 0 < broker["port"] < 65536))

    def export(self, entry):
        data = dict(entry.data) | dict(entry.options)
        if "broker" not in data:
            return None
        unknown = set(data) - self.broker_fields - self.option_fields - self.secret_fields
        if unknown:
            raise InvalidData("MQTT has configuration fields that cannot be exported safely.")
        secrets = {key for key in self.secret_fields if data.get(key)}
        if data.get("certificate") in (None, "", "auto", "off"):
            secrets.discard("certificate")
        broker = {key: data[key] for key in self.broker_fields - secrets if key in data}
        options = {key: data[key] for key in self.option_fields if key in data}
        return {"steps": {"broker": broker, **({"options": options} if options else {})},
                "secrets": sorted(secrets)}

    def required_secrets(self, declaration):
        return [f"mqtt/{key}" for key in declaration["secrets"]]

    def answers(self, declaration, credentials):
        answers = dict(declaration["steps"]["broker"])
        for key in declaration["secrets"]:
            value = credentials.get(key)
            if not value:
                raise InvalidData("Required MQTT credentials are missing.")
            answers[key] = json.loads(value) if key == "ws_headers" else value
        return answers

    @staticmethod
    def form_fields(fields):
        """The broker form asks for certificate choices, not the entry's certificate value."""
        values = {key: value for key, value in fields.items() if key != "certificate"}
        values["set_ca_cert"] = "auto" if fields.get("certificate") == "auto" else "off"
        values["set_client_cert"] = bool(fields.get("client_cert") and fields.get("client_key"))
        return values

    def answer(self, fields, route):
        def respond(result):
            if result["type"] == "menu":
                return {"next_step_id": route} if route in result.get("menu_options", ()) else None
            schema = result.get("data_schema")
            if schema is None:
                return fields
            return form_reply(schema, fields)
        return respond

    def matches(self, existing, requested):
        return all(existing.get(key) == value or (key in self.secret_fields and not existing.get(key) and not value)
                   for key, value in requested.items())

    async def apply(self, hass, declaration, credentials):
        broker = self.answers(declaration, credentials.get(self.domain, {}))
        options = declaration["steps"].get("options", {})
        entries = hass.config_entries.async_entries(self.domain)
        if len(entries) > 1:
            return "Multiple MQTT entries; no unique target."
        entry = next(iter(entries), None)
        existing = dict(entry.data) | dict(entry.options) if entry else {}
        for key in self.secret_fields - set(declaration["secrets"]) - broker.keys():
            if existing.get(key):
                broker[key] = {} if key == "ws_headers" else ""
        if not entry or not self.matches(existing, broker):
            context = {"source": SOURCE_RECONFIGURE, "entry_id": entry.entry_id} if entry else {"source": SOURCE_USER}
            result = await hass.config_entries.flow.async_init(self.domain, context=context)
            problem = await drive(hass, result, self.answer(self.form_fields(broker), "broker"), own=True,
                                  done=("reconfigure_successful",))
            if problem:
                return f"MQTT broker configuration flow failed: {problem}"
            entries = hass.config_entries.async_entries(self.domain)
            entry = next(iter(entries), None)
        if entry is None:
            return "MQTT configuration flow did not create an entry."
        existing = dict(entry.data) | dict(entry.options)
        if not self.matches(existing, broker):
            return "MQTT broker configuration did not match the declaration."
        if any(existing.get(key) != value for key, value in options.items()):
            manager = hass.config_entries.options
            result = await manager.async_init(entry.entry_id)
            problem = await drive(hass, result, self.answer(options, "options"), own=True, done=(), manager=manager)
            if problem:
                return "MQTT options flow failed."
        current = dict(entry.data) | dict(entry.options)
        if any(current.get(key) != value for key, value in options.items()):
            return "MQTT options did not match the declaration."
        state = getattr(entry.state, "value", entry.state)
        return "MQTT broker connection failed." if state in ("setup_error", "setup_retry") else ""
