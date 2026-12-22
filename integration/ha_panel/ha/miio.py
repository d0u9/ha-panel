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
        # Manual setup skips the Xiaomi cloud login; HA drops its own discovery flow for the device once added.
        return await drive(hass, result, by_step({"cloud": {"manual": True}, "manual": answer}), own=True, done=())
    # Reconfiguring reloads the entry, so a device already right is left connected.
    if {name: entry.data.get(name) for name in answer} == answer:
        return None
    result = await entries.flow.async_init(DOMAIN, context={"source": SOURCE_RECONFIGURE, "entry_id": entry.entry_id})
    return await drive(hass, result, by_step({"reconfigure": answer}), own=True, done=("reconfigure_successful",))


def keyed(_entry):
    return False
