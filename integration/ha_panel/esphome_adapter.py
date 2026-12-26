"""ESPHome device declarations."""

from .wanted import SCANNING_MODES, valid_port

DOMAIN = "esphome"
FIELDS = {"mac", "host", "port", "allow_actions", "bluetooth_scanning_mode", "subscribe_logs", "encrypted"}


def valid(device):
    return (
        set(device) <= FIELDS
        and isinstance(device.get("host", ""), str)
        and isinstance(device.get("allow_actions", False), bool)
        and isinstance(device.get("subscribe_logs", False), bool)
        and device.get("bluetooth_scanning_mode", SCANNING_MODES[0]) in SCANNING_MODES
        and isinstance(device.get("encrypted", False), bool)
        and ("port" not in device or valid_port(device["port"]))
    )


def requires_secret(device):
    return device.get("encrypted", False)
