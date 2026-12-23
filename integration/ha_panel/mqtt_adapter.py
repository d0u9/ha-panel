"""MQTT broker declarations and credential references."""

import json

from .store import InvalidData
from .wanted import BROKER_CERTIFICATE_CHOICES, BROKER_OPTIONS, BROKER_SECRETS, BROKER_SETTINGS, Broker, valid_port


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
                and broker.get("certificate") in BROKER_CERTIFICATE_CHOICES
                and not set(broker).intersection(secrets)
                and isinstance(broker.get("broker"), str) and bool(broker["broker"])
                and ("port" not in broker or valid_port(broker["port"])))

    def export(self, broker):
        """Declare the current broker as an administrator would write it."""
        if broker.unknown:
            raise InvalidData("MQTT has configuration fields that cannot be exported safely.")
        steps = {"broker": broker.settings, **({"options": broker.options} if broker.options else {})}
        return {"steps": steps, "secrets": sorted(broker.secrets)}

    def required_secrets(self, declaration):
        return [f"mqtt/{key}" for key in declaration["secrets"]]

    def wanted(self, declaration, credentials):
        secrets = {key: credentials.get(key) for key in declaration["secrets"]}
        if not all(secrets.values()):
            raise InvalidData("Required MQTT credentials are missing.")
        if "ws_headers" in secrets:
            secrets["ws_headers"] = json.loads(secrets["ws_headers"])
        return Broker(declaration["steps"]["broker"], declaration["steps"].get("options", {}), secrets)
