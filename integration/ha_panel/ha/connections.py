"""Devices Home Assistant's integrations are connected to."""

from homeassistant.config_entries import EVENT_FLOW_DISCOVERED, SOURCE_IGNORE
from homeassistant.loader import IntegrationNotFound, async_get_integration

from ..wanted import FAILED, ConnectedDevice, ExistingDevice, Outcome
from . import esphome, generic, miio
from .flows import entry_mac, find_entry, on_entries
from .kind import Kind, on_events

# Each has async connect(hass, device), returning an Outcome or None once applied, and keyed(entry).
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
    return await module_for(device.integration).connect(hass, device)


def current_devices(hass):
    return [ExistingDevice(entry.domain, entry_mac(entry), module_for(entry.domain).keyed(entry))
            for entry in hass.config_entries.async_entries()]


KINDS = {ConnectedDevice: Kind(listen, ensure_connected, current=current_devices)}
