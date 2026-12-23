"""ESPHome device declarations."""

from .wanted import valid_port

DOMAIN = "esphome"
FIELDS = {"mac", "host", "port", "allow_actions", "encrypted"}
NO_SECRET = "No encryption key in the credentials file."


def valid(device):
    return (
        set(device) <= FIELDS
        and isinstance(device.get("host", ""), str)
        and isinstance(device.get("allow_actions", False), bool)
        and isinstance(device.get("encrypted", False), bool)
        and ("port" not in device or valid_port(device["port"]))
    )


def requires_secret(device, keyed):
    return device.get("encrypted", False) or keyed


def export_device(device, keyed):
    return device | {"encrypted": True} if requires_secret(device, keyed) else device
