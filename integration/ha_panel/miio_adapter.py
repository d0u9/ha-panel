"""Connect a declared Xiaomi miio device locally, with its host and token, through HA's own flows."""

from homeassistant.config_entries import SOURCE_RECONFIGURE, SOURCE_USER

from .flows import by_step, drive, find_entry

DOMAIN = "xiaomi_miio"
FIELDS = {"mac", "host"}


def valid(device):
    return set(device) == FIELDS and isinstance(device["host"], str) and bool(device["host"])


async def apply(hass, _logger, _domain, device, token):
    """Add the device, or reconfigure it when HA's host or token differs; return "" once applied, else the problem."""
    if token is None:
        return "No token in the credentials file."
    answer = {"host": device["host"], "token": token}
    entries = hass.config_entries
    entry = find_entry(hass, DOMAIN, device["mac"])
    if entry is None:
        result = await entries.flow.async_init(DOMAIN, context={"source": SOURCE_USER})
        # Manual setup skips the Xiaomi cloud login; HA drops its own discovery flow for the device once added.
        return await drive(hass, result, by_step({"cloud": {"manual": True}, "manual": answer}), own=True, done=())
    # Reconfiguring reloads the entry, so a device already right is left connected.
    if {name: entry.data.get(name) for name in answer} == answer:
        return ""
    result = await entries.flow.async_init(DOMAIN, context={"source": SOURCE_RECONFIGURE, "entry_id": entry.entry_id})
    return await drive(hass, result, by_step({"reconfigure": answer}), own=True, done=("reconfigure_successful",))


def requires_secret(device, entry=None):
    return True


def export_device(device, entry):
    return device
