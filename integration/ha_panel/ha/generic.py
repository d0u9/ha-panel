"""Confirm Home Assistant's discovery flow for a device of an integration with no module of its own."""

from ..wanted import WAITING, Outcome
from .flows import discovered, drive, find_entry


def confirm(result):
    """Only a form that asks for nothing is answered; one that needs input waits for a module of its own."""
    schema = result.get("data_schema")
    return {} if schema is None or not schema.schema else None


async def connect(hass, device):
    if find_entry(hass, device.integration, device.mac) is not None:
        return None
    flows = discovered(hass, device.integration, device.mac)
    if not flows:
        return Outcome(WAITING, "The device is not discovered.")
    return await drive(hass, flows[0], confirm, own=False, done=("already_configured",))


def keyed(_entry):
    return False
