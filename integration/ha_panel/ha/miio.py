"""Connect a Xiaomi miio device locally, with its host and token, through Home Assistant's own flows."""

from homeassistant.config_entries import SOURCE_RECONFIGURE, SOURCE_USER

from .flows import by_step, drive, find_entry

DOMAIN = "xiaomi_miio"


async def connect(hass, device):
    """Add the device, or reconfigure it when Home Assistant's host or token differs."""
    answer = {"host": device.settings["host"], "token": device.secret}
    entries = hass.config_entries
    entry = find_entry(hass, DOMAIN, device.mac)
    if entry is None:
        result = await entries.flow.async_init(DOMAIN, context={"source": SOURCE_USER})
        # A device known already, of another MAC then, ends as reauth_successful.
        # Manual setup skips the Xiaomi cloud login; HA drops its own discovery flow for the device once added.
        return await drive(hass, result, by_step({"cloud": {"manual": True}, "manual": answer}), own=True, done=("reauth_successful",))
    # Reconfiguring reloads the entry, so a device already right is left connected.
    answer = {"host": answer["host"] if device.sets("host") else entry.data["host"], "token": answer["token"] if device.sets("secret") else entry.data["token"]}
    if {name: entry.data.get(name) for name in answer} == answer:
        return None
    result = await entries.flow.async_init(DOMAIN, context={"source": SOURCE_RECONFIGURE, "entry_id": entry.entry_id})
    return await drive(hass, result, by_step({"reconfigure": answer}), own=True, done=("reconfigure_successful",))


def settings(entry, _declared):
    return {"host": entry.data.get("host")}


def left_out(entry):
    return set(entry.options)
