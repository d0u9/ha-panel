"""Connect a declared ESPHome device through HA's own config and options flows."""

from homeassistant.config_entries import SOURCE_REAUTH, SOURCE_USER

from .flows import by_step, discovered, drive, find_entry

DOMAIN = "esphome"
FIELDS = {"mac", "host", "port", "allow_actions", "encrypted"}
KEY = "noise_psk"
ALLOW = "allow_service_calls"
DONE = ("already_configured", "reauth_successful")

# ESPHome's user step reports this when nothing answers at the host and port.
UNREACHABLE = ("connection_error",)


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


async def apply(hass, logger, _domain, device, key):
    """HA discovers devices and asks for a new key itself; this answers its flows.

    Return "" once applied, None while HA has neither an entry nor a way to add one or the device does not
    answer at its address, else the problem.
    """
    flows = hass.config_entries.flow
    answers = {"discovery_confirm": {}, "user": {"host": device.get("host"), "port": device.get("port", 6053)}}
    if key is not None:
        answers |= {"encryption_key": {KEY: key}, "reauth_confirm": {KEY: key}}
    answer = by_step(answers)
    entry = find_entry(hass, DOMAIN, device["mac"])
    if requires_secret(device, entry) and key is None:
        return "No encryption key in the credentials file."
    if entry is not None:
        for flow in flows.async_progress_by_handler(DOMAIN, match_context={"source": SOURCE_REAUTH, "entry_id": entry.entry_id}):
            problem = await drive(hass, flow, answer, own=False, done=DONE)
            if problem:
                return problem
        return await set_actions(hass, logger, entry, device.get("allow_actions", False))
    found = discovered(hass, DOMAIN, device["mac"])
    if found:
        return await drive(hass, found[0], answer, own=False, done=DONE)
    if not device.get("host"):
        return None
    return await drive(hass, await flows.async_init(DOMAIN, context={"source": SOURCE_USER}), answer, own=True, done=DONE,
                       unreachable=UNREACHABLE)


async def set_actions(hass, logger, entry, wanted):
    """Whether the device may call HA actions, set through the options form; its other options keep their values."""
    options = hass.config_entries.options
    result = await options.async_init(entry.entry_id)
    values = {str(key): key.default() for key in result["data_schema"].schema}
    if values.get(ALLOW) == wanted:
        options.async_abort(result["flow_id"])
        return ""
    if ALLOW not in values:
        options.async_abort(result["flow_id"])
        return f"Options have no {ALLOW}."
    result = await options.async_configure(result["flow_id"], {**values, ALLOW: wanted})
    if result["type"] != "create_entry":
        return f"Options not saved: {result.get('reason')}"
    logger.info("ESPHome device actions set", extra={"mac": entry.unique_id, "allow": wanted})
    return ""


def requires_secret(device, entry=None):
    return device.get("encrypted", False) or bool(entry and entry.data.get(KEY))


def export_device(device, entry):
    return device | {"encrypted": True} if requires_secret(device, entry) else device
