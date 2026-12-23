"""Connect an ESPHome device through Home Assistant's own config and options flows."""

from homeassistant.config_entries import SOURCE_RECONFIGURE, SOURCE_USER

from ..wanted import APPLIED, FAILED, WAITING, Outcome
from .flows import by_step, discovered, drive, find_entry, renew_key

DOMAIN = "esphome"
KEY = "noise_psk"
ALLOW = "allow_service_calls"
DONE = ("already_configured", "already_configured_detailed", "already_configured_updates", "reauth_successful", "reconfigure_successful")
# ESPHome's user step reports this when nothing answers at the host and port.
UNREACHABLE = ("connection_error",)


def settings(entry, declared):
    """The address is left out: it follows Home Assistant's discovery. What is off and not declared is no setting."""
    # Without the option ESPHome allows actions.
    found = {"allow_actions": entry.options.get(ALLOW, True), "encrypted": bool(entry.data.get(KEY))}
    return {name: value for name, value in found.items() if value or name in declared}


async def connect(hass, device):
    """Home Assistant discovers devices and asks for a new key itself; this answers its flows."""
    flows = hass.config_entries.flow
    host = device.settings.get("host")
    address = {"host": host, "port": device.settings.get("port", 6053)}
    answers = {"discovery_confirm": {}, "user": address}
    if device.secret is not None:
        answers |= {"encryption_key": {KEY: device.secret}, "reauth_confirm": {KEY: device.secret}}
    answer = by_step(answers)
    entry = find_entry(hass, DOMAIN, device.mac)
    if entry is not None:
        return await update(hass, entry, device, address, answer)
    found = discovered(hass, DOMAIN, device.mac)
    if found:
        outcome = await drive(hass, found[0], answer, own=False, done=DONE)
    elif host:
        outcome = await drive(hass, await flows.async_init(DOMAIN, context={"source": SOURCE_USER}), answer, own=True, done=DONE,
                              unreachable=UNREACHABLE)
    else:
        return Outcome(WAITING, "The device is not discovered.")
    # The forms do not ask about actions; a new device may call none.
    entry = find_entry(hass, DOMAIN, device.mac)
    if outcome.state != APPLIED or entry is None or "allow_actions" not in device.settings:
        return outcome
    return await set_actions(hass, entry, device.settings["allow_actions"])


async def update(hass, entry, device, address, answer):
    """Set what changed on a device Home Assistant is connected to."""
    flows = hass.config_entries.flow
    # The address comes first: at the old one no device refuses the old key.
    # On the first declaration Home Assistant's own address stays: discovery keeps it current.
    if device.fields is not None and device.sets("host", "port") and address["host"] and {name: entry.data.get(name) for name in address} != address:
        outcome = None
        if device.sets("secret") and device.secret:
            # Only adding the device again asks for a new key at a new address; Home Assistant then updates the entry it has.
            result = await flows.async_init(DOMAIN, context={"source": SOURCE_USER})
            outcome = await drive(hass, result, answer, own=True, done=DONE, unreachable=UNREACHABLE)
        if outcome is None or outcome.state != APPLIED:
            result = await flows.async_init(DOMAIN, context={"source": SOURCE_RECONFIGURE, "entry_id": entry.entry_id})
            outcome = await drive(hass, result, answer, own=True, done=DONE, unreachable=UNREACHABLE)
        if outcome.state != APPLIED:
            return outcome
    if device.sets("secret"):
        outcome = await renew_key(hass, entry, device, KEY, answer, DONE)
        if outcome is not None:
            return outcome
    # A device declared without the setting keeps Home Assistant's; one that no longer declares it gets the default.
    if not device.sets("allow_actions") or device.fields is None and "allow_actions" not in device.settings:
        return None
    return await set_actions(hass, entry, device.settings.get("allow_actions", False))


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
