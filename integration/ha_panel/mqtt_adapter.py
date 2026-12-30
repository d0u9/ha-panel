"""MQTT broker declarations and credential references."""

import json

from .store import InvalidData
from .wanted import BROKER_MESSAGES, BROKER_OPTIONS, BROKER_SECRETS, BROKER_SETTINGS, SYSTEM_CERTIFICATES, Broker, valid_port

STEPS = ("broker", "options")
MESSAGE_FIELDS = {"topic", "payload", "qos", "retain"}


def valid_setting(field):
    step, _, name = field.partition("/")
    return step in STEPS and name != ""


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

    def valid(self, item):
        """Each setting is a field of its own, named broker/port or options/discovery, beside the names of the secrets."""
        if not isinstance(item, dict) or any(value is None or field != "secrets" and not valid_setting(field) for field, value in item.items()):
            return False
        steps, secrets = self.steps(item), item.get("secrets", [])
        if not isinstance(secrets, list) or any(not isinstance(key, str) or key not in BROKER_SECRETS for key in secrets):
            return False
        broker, options = steps["broker"], steps["options"]
        return (set(broker) <= BROKER_SETTINGS and set(options) <= BROKER_OPTIONS
                and broker.get("certificate", SYSTEM_CERTIFICATES) == SYSTEM_CERTIFICATES
                and all(valid_message(options[name]) for name in BROKER_MESSAGES & options.keys())
                and not set(broker).intersection(secrets)
                and isinstance(broker.get("broker"), str) and bool(broker["broker"])
                and ("port" not in broker or valid_port(broker["port"])))

    def normal(self, item):
        return item | {"secrets": sorted(item.get("secrets", []))}

    def steps(self, item):
        """Return the settings by the step of HA's form that asks for them."""
        steps = {step: {} for step in STEPS}
        for field, value in item.items():
            step, _, name = field.partition("/")
            if name and value is not None:
                steps[step][name] = value
        return steps

    def secrets(self, item):
        return {f"mqtt/{name}": True for name in item["secrets"]}

    def wanted(self, change, secrets):
        """Which secret is another one is not known, so a changed one sets them all."""
        steps, before = self.steps(change.item), change.before
        names = {field.partition("/")[2] for field in change.fields if field != "secrets"}
        if change.secret or "secrets" in change.fields:
            names |= {*change.item["secrets"], *(before or {}).get("secrets", ())}
        values = {name.partition("/")[2]: secret for name, secret in secrets.items()}
        if "ws_headers" in values:
            values["ws_headers"] = headers(values["ws_headers"])
        return Broker(steps["broker"], steps["options"], values, None if before is None else frozenset(names))

    def current(self, broker):
        found = {f"{step}/{name}": value for step, values in (("broker", broker.settings), ("options", broker.options)) for name, value in values.items()}
        return self.normal(found | {"secrets": broker.secrets})

    def check_export(self, broker):
        if broker.unknown:
            raise InvalidData("MQTT has configuration fields that cannot be exported safely.")
