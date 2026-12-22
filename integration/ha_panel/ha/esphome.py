"""Connect an ESPHome device through Home Assistant's own config and options flows."""

from homeassistant.config_entries import SOURCE_REAUTH, SOURCE_USER

from ..wanted import APPLIED, FAILED, WAITING, Outcome
from .flows import by_step, discovered, drive, find_entry

DOMAIN = "esphome"
KEY = "noise_psk"
ALLOW = "allow_service_calls"
DONE = ("already_configured", "reauth_successful")
# ESPHome's user step reports this when nothing answers at the host and port.
UNREACHABLE = ("connection_error",)


def keyed(entry):
    return bool(entry.data.get(KEY))


async def connect(hass, device):
    """Home Assistant discovers devices and asks for a new key itself; this answers its flows."""
    flows = hass.config_entries.flow
    host = device.settings.get("host")
    answers = {"discovery_confirm": {}, "user": {"host": host, "port": device.settings.get("port", 6053)}}
    if device.secret is not None:
        answers |= {"encryption_key": {KEY: device.secret}, "reauth_confirm": {KEY: device.secret}}
    answer = by_step(answers)
    entry = find_entry(hass, DOMAIN, device.mac)
    if entry is not None:
        for flow in flows.async_progress_by_handler(DOMAIN, match_context={"source": SOURCE_REAUTH, "entry_id": entry.entry_id}):
            outcome = await drive(hass, flow, answer, own=False, done=DONE)
            if outcome.state != APPLIED:
                return outcome
        return await set_actions(hass, entry, device.settings.get("allow_actions", False))
    found = discovered(hass, DOMAIN, device.mac)
    if found:
        return await drive(hass, found[0], answer, own=False, done=DONE)
    if not host:
        return Outcome(WAITING, "The device is not discovered.")
    return await drive(hass, await flows.async_init(DOMAIN, context={"source": SOURCE_USER}), answer, own=True, done=DONE,
                       unreachable=UNREACHABLE)


async def set_actions(hass, entry, wanted):
    """Whether the device may call actions, set through the options form; its other options keep their values."""
    options = hass.config_entries.options
    result = await options.async_init(entry.entry_id)
    values = {str(key): key.default() for key in result["data_schema"].schema}
    if values.get(ALLOW) == wanted:
        options.async_abort(result["flow_id"])
        return None
    if ALLOW not in values:
        options.async_abort(result["flow_id"])
        return Outcome(FAILED, f"Options have no {ALLOW}.")
    result = await options.async_configure(result["flow_id"], {**values, ALLOW: wanted})
    if result["type"] != "create_entry":
        return Outcome(FAILED, f"Options not saved: {result.get('reason')}")
    return Outcome(APPLIED, change="actions allowed" if wanted else "actions refused")
