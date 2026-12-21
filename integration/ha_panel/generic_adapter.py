"""Confirm HA's discovery flow for a declared device of an integration with no adapter of its own."""

from .flows import discovered, drive, find_entry


def valid(device):
    return set(device) == {"mac"}


def confirm(result):
    """Only a form that asks for nothing is answered; one that needs input waits for an adapter of its own."""
    schema = result.get("data_schema")
    return {} if schema is None or not schema.schema else None


async def apply(hass, _logger, domain, device, _secret):
    """Return "" once HA has the device, None until HA discovers it, else the problem."""
    if find_entry(hass, domain, device["mac"]) is not None:
        return ""
    flows = discovered(hass, domain, device["mac"])
    if not flows:
        return None
    return await drive(hass, flows[0], confirm, own=False, done=("already_configured",))


def requires_secret(device, entry=None):
    return False


def export_device(device, entry):
    return device
