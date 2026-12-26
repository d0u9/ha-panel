"""Connect an ESPHome device through Home Assistant's own config and options flows."""

from homeassistant.config_entries import ConfigEntryState, SOURCE_RECONFIGURE, SOURCE_USER

from ..wanted import APPLIED, FAILED, SCANNING_MODES, WAITING, Outcome
from .flows import by_step, discovered, drive, find_entry, renew_key

DOMAIN = "esphome"
KEY = "noise_psk"
ALLOW = "allow_service_calls"
SCANNING = "bluetooth_scanning_mode"
LOGS = "subscribe_logs"
# Per setting: the option that holds it, and its value on a device that no longer declares it.
OPTIONS = {"allow_actions": (ALLOW, False), "bluetooth_scanning_mode": (SCANNING, SCANNING_MODES[0]), "subscribe_logs": (LOGS, False)}
KNOWN_OPTIONS = {option for option, _ in OPTIONS.values()}
DONE = ("already_configured", "already_configured_detailed", "already_configured_updates", "reauth_successful", "reconfigure_successful")
# ESPHome's user step reports this when nothing answers at the host and port.
UNREACHABLE = ("connection_error",)


def settings(entry, declared):
    """The address is left out: it follows Home Assistant's discovery. What is off and not declared is no setting."""
    # Without the option ESPHome allows actions.
    # The scanning mode is exported at its default too: a new home would take the firmware's.
    found = {"allow_actions": entry.options.get(ALLOW, True), "bluetooth_scanning_mode": entry.options.get(SCANNING),
             "subscribe_logs": entry.options.get(LOGS, False), "encrypted": bool(entry.data.get(KEY))}
    return {name: value for name, value in found.items() if value or name in declared}


def left_out(entry):
    return entry.options.keys() - KNOWN_OPTIONS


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
    # The forms do not ask for options; a new device may call no actions.
    entry = find_entry(hass, DOMAIN, device.mac)
    if outcome.state != APPLIED or entry is None:
        return outcome
    return await set_options(hass, entry, device) or outcome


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
    return await set_options(hass, entry, device)


def options_to_set(device):
    """A device declared without a setting keeps Home Assistant's; one that no longer declares it gets the default."""
    return {option: device.settings.get(name, default) for name, (option, default) in OPTIONS.items()
            if device.sets(name) and (device.fields is not None or name in device.settings)}


async def set_options(hass, entry, device):
    """Set what the options form asks for, in one save, as each one connects to the device again; other options keep their values."""
    wanted = options_to_set(device)
    if not wanted:
        return None
    options = hass.config_entries.options
    result = await options.async_init(entry.entry_id)
    values = {str(key): key.default() for key in result["data_schema"].schema}
    offered = {name: value for name, value in wanted.items() if name in values}
    if any(values[name] != value for name, value in offered.items()):
        result = await options.async_configure(result["flow_id"], values | offered)
        if result["type"] != "create_entry":
            return Outcome(FAILED, f"Options not saved: {result.get('reason')}")
        outcome = Outcome(APPLIED, change="options set")
    else:
        options.async_abort(result["flow_id"])
        outcome = None
    if lacking := wanted.keys() - values.keys() - {SCANNING}:
        return Outcome(FAILED, f"Home Assistant offers no {', '.join(sorted(lacking))} for {entry.title}.")
    if SCANNING in wanted and SCANNING not in values and device.settings.get("bluetooth_scanning_mode"):
        return no_scanning_mode(entry)
    return outcome


def no_scanning_mode(entry):
    """Home Assistant offers the mode once the device has connected and shown that it is a Bluetooth proxy."""
    connected = entry.state is ConfigEntryState.LOADED and entry.runtime_data.device_info
    if not connected:
        return Outcome(WAITING, "The device is not connected yet.")
    return Outcome(FAILED, f"{entry.title} is connected, but its scanning mode cannot be set: its firmware has no Bluetooth proxy, or one that is too old. "
                           "Remove bluetooth_scanning_mode from its declaration in devices.json, or install a firmware with bluetooth_proxy.")
