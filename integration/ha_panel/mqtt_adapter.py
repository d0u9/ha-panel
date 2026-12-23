"""MQTT broker declarations and credential references."""

import json

from .store import InvalidData
from .wanted import BROKER_MESSAGES, BROKER_OPTIONS, BROKER_SECRETS, BROKER_SETTINGS, SYSTEM_CERTIFICATES, Broker, valid_port

MESSAGE_FIELDS = {"topic", "payload", "qos", "retain"}


def valid_message(message):
    return isinstance(message, dict) and (not message or "topic" in message and set(message) <= MESSAGE_FIELDS)


def headers(secret):
    """The WebSocket headers, which the credentials file holds as JSON text."""
    try:
        found = json.loads(secret)
    except ValueError:
        found = None
    if not isinstance(found, dict) or not all(isinstance(value, str) for value in found.values()):
        raise InvalidData("The secret ws_headers is not a JSON object of texts.")
    return found


class Mqtt:
    domain = "mqtt"
    kind = Broker

    def valid(self, declaration):
        if not isinstance(declaration, dict) or set(declaration) != {"steps", "secrets"}:
            return False
        steps, secrets = declaration["steps"], declaration["secrets"]
        if not isinstance(steps, dict) or "broker" not in steps or not set(steps) <= {"broker", "options"}:
            return False
        if not isinstance(secrets, list) or any(not isinstance(key, str) or key not in BROKER_SECRETS for key in secrets):
            return False
        broker, options = steps["broker"], steps.get("options", {})
        return (isinstance(broker, dict) and set(broker) <= BROKER_SETTINGS
                and isinstance(options, dict) and set(options) <= BROKER_OPTIONS
                and broker.get("certificate", SYSTEM_CERTIFICATES) == SYSTEM_CERTIFICATES
                and all(valid_message(options[name]) for name in BROKER_MESSAGES & options.keys())
                and not set(broker).intersection(secrets)
                and isinstance(broker.get("broker"), str) and bool(broker["broker"])
                and ("port" not in broker or valid_port(broker["port"])))

    def fields(self, declaration):
        """Each setting is a field of its own, named broker/port or options/discovery, beside the names of the secrets."""
        steps = {f"{step}/{name}": value for step, values in declaration["steps"].items() for name, value in values.items()}
        return steps | {"secrets": sorted(declaration["secrets"])}

    def declaration(self, item):
        steps = {"broker": {}, "options": {}}
        for field, value in item.items():
            step, _, name = field.partition("/")
            if name and value is not None:
                steps[step][name] = value
        return {"steps": {step: values for step, values in steps.items() if values or step == "broker"}, "secrets": item.get("secrets") or []}

    def secrets(self, item):
        return {f"mqtt/{name}": True for name in item["secrets"]}

    def wanted(self, change, secrets):
        """Which secret is another one is not known, so a changed one sets them all."""
        steps, before = self.declaration(change.item)["steps"], change.before
        names = {field.partition("/")[2] for field in change.fields if field != "secrets"}
        if change.secret or "secrets" in change.fields:
            names |= {*change.item["secrets"], *(before or {}).get("secrets", ())}
        values = {name.partition("/")[2]: secret for name, secret in secrets.items()}
        if "ws_headers" in values:
            values["ws_headers"] = headers(values["ws_headers"])
        return Broker(steps["broker"], steps.get("options", {}), values, None if before is None else frozenset(names))

    def current(self, broker):
        return self.fields({"steps": {"broker": broker.settings, "options": broker.options}, "secrets": broker.secrets})

    def check_export(self, broker):
        if broker.unknown:
            raise InvalidData("MQTT has configuration fields that cannot be exported safely.")
