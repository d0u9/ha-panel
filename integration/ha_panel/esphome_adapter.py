"""ESPHome device declarations."""

DOMAIN = "esphome"
FIELDS = {"mac", "host", "port", "allow_actions", "encrypted"}
NO_SECRET = "No encryption key in the credentials file."


def valid(device):
    port = device.get("port", 6053)
    return (
        set(device) <= FIELDS
        and isinstance(device.get("host", ""), str)
        and isinstance(device.get("allow_actions", False), bool)
        and isinstance(device.get("encrypted", False), bool)
        and type(port) is int
        and 0 < port < 65536
    )


def requires_secret(device, keyed):
    return device.get("encrypted", False) or keyed


def export_device(device, keyed):
    return device | {"encrypted": True} if requires_secret(device, keyed) else device
