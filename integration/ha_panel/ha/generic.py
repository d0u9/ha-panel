"""Confirm Home Assistant's discovery flow for a device of an integration with no module of its own."""

from ..wanted import WAITING, Outcome
from .flows import discovered, drive, find_entry, renew_key

# What the forms of Home Assistant's Bluetooth integrations call the key of an encrypted device.
KEY = "bindkey"


def answer_with(secret):
    """Answer a form that asks for nothing, or only for the key when there is one; another waits for a module of its own."""

    def answer(result):
        schema = result.get("data_schema")
        asked = [str(field) for field in schema.schema] if schema is not None else []
        if asked == [KEY] and secret:
            return {KEY: secret}
        return None if asked else {}

    return answer


async def connect(hass, device):
    entry = find_entry(hass, device.integration, device.mac)
    if entry is not None:
        return await renew_key(hass, entry, device, KEY, answer_with(device.secret), ("reauth_successful",)) if device.sets("secret") else None
    flows = discovered(hass, device.integration, device.mac)
    if not flows:
        return Outcome(WAITING, "The device is not discovered.")
    return await drive(hass, flows[0], answer_with(device.secret), own=False, done=("already_configured",))


def settings(entry, declared):
    encrypted = bool(entry.data.get(KEY))
    return {"encrypted": encrypted} if encrypted or "encrypted" in declared else {}


def left_out(entry):
    return set(entry.options)
