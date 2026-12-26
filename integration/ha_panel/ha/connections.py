"""Devices Home Assistant's integrations are connected to."""

from homeassistant.config_entries import EVENT_FLOW_DISCOVERED, SOURCE_IGNORE
from homeassistant.loader import IntegrationNotFound, async_get_integration

from ..wanted import APPLIED, FAILED, REFUSED, ConnectedDevice, Outcome
from . import esphome, generic, miio
from .entities import of_connection
from .flows import find_entry, on_entries
from .kind import Kind, on_events

# Each has async connect(hass, device), returning an Outcome or None once applied, settings(entry, declared), what the entry says of what is declared,
# and left_out(entry), the names of its options that settings does not tell.
INTEGRATIONS = {module.DOMAIN: module for module in (esphome, miio)}


def module_for(domain):
    return INTEGRATIONS.get(domain, generic)


def listen(hass, run):
    return on_events(EVENT_FLOW_DISCOVERED)(hass, run) + on_entries(INTEGRATIONS)(hass, run)


async def ensure_connected(hass, device):
    try:
        await async_get_integration(hass, device.integration)
    except IntegrationNotFound:
        return Outcome(FAILED, "No such integration.")
    entry = find_entry(hass, device.integration, device.mac)
    if entry is not None and entry.source == SOURCE_IGNORE:
        return Outcome(FAILED, "Ignored in HA.")
    outcome = await module_for(device.integration).connect(hass, device) or Outcome(APPLIED)
    if outcome.state != APPLIED or entry is not None:
        return outcome
    if find_entry(hass, device.integration, device.mac) is None:
        # Trying again would connect that one again, every time.
        return Outcome(REFUSED, "Another device answers at its address.")
    return Outcome(APPLIED, change="added")


async def look_connected(hass, device):
    entry = find_entry(hass, device.integration, device.mac)
    if entry is None or entry.source == SOURCE_IGNORE:
        return None
    module = module_for(device.integration)
    return device._replace(settings=module.settings(entry, device.settings), secret=None, title=entry.title,
                           left_out=tuple(sorted(module.left_out(entry))))


async def entities_of_connection(hass, device):
    entry = find_entry(hass, device.integration, device.mac)
    return of_connection(hass, entry.entry_id) if entry else []


async def drop_connected(hass, device):
    """Remove the config entry; one the administrator told Home Assistant to ignore is no connection."""
    entry = find_entry(hass, device.integration, device.mac)
    if entry is None or entry.source == SOURCE_IGNORE:
        return None
    await hass.config_entries.async_remove(entry.entry_id)
    return Outcome(APPLIED, change="removed")


KINDS = {ConnectedDevice: Kind(listen, ensure_connected, look=look_connected, drop=drop_connected, belongings=entities_of_connection)}
