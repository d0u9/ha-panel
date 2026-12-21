"""Connect administrator-declared devices through each integration's adapter and HA's own flows."""

import asyncio
import json
import re

from homeassistant.config_entries import EVENT_FLOW_DISCOVERED, SIGNAL_CONFIG_ENTRY_CHANGED
from homeassistant.const import EVENT_HOMEASSISTANT_STARTED
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers.dispatcher import async_dispatcher_connect

from . import esphome_adapter, miio_adapter
from .credentials import read_credentials
from .issues import report_unapplied
from .store import InvalidData, Section

SECTION = "devices"
FILE = "devices.json"
# Each adapter has DOMAIN, valid(device) and async apply(hass, logger, device, secret).
ADAPTERS = {adapter.DOMAIN: adapter for adapter in (esphome_adapter, miio_adapter)}
MAC = r"([0-9a-f]{2}:){5}[0-9a-f]{2}"


def decode_devices(content):
    """Return {integration: devices}; each device is keyed by its WiFi MAC, HA's entry unique ID."""
    try:
        document = json.loads(content)
        if set(document) <= set(ADAPTERS) and all(valid_devices(ADAPTERS[name], devices) for name, devices in document.items()):
            return document
    except (ValueError, TypeError, AttributeError) as error:
        raise InvalidData("Invalid device configuration.") from error
    raise InvalidData("Invalid device configuration.")


def valid_devices(adapter, devices):
    macs = [device["mac"] for device in devices if isinstance(device, dict) and isinstance(device.get("mac"), str)]
    return (
        isinstance(devices, list)
        and len(macs) == len(devices) == len(set(macs))
        and all(re.fullmatch(MAC, mac) for mac in macs)
        and all(adapter.valid(device) for device in devices)
    )


def validate(content):
    decode_devices(content)


DEFINITION = Section(FILE, validate, default=b"{}")


class DevicePolicy:
    """Reconcile every declared device on startup, discovery, entry changes and saves."""

    def __init__(self, hass, store, logger, credentials):
        self.hass = hass
        self.store = store
        self.logger = logger
        self.credentials = credentials
        self.lock = asyncio.Lock()

    def register(self):
        for event in (EVENT_HOMEASSISTANT_STARTED, EVENT_FLOW_DISCOVERED):
            self.hass.bus.async_listen(event, self.reconcile)
        # Entry changes include a reauth request after a device refused its key.
        async_dispatcher_connect(self.hass, SIGNAL_CONFIG_ENTRY_CHANGED, self.entry_changed)

    async def entry_changed(self, _change, entry):
        if entry.domain in ADAPTERS:
            await self.reconcile()

    async def reconcile(self, _event=None):
        async with self.lock:
            failures, missing = [], []
            try:
                content, _, _ = await self.hass.async_add_executor_job(self.store.read, SECTION, FILE)
                declared = decode_devices(content)
                secrets = await self.hass.async_add_executor_job(read_credentials, self.credentials)
            except ValueError as error:
                declared, failures = {}, [{"error": str(error)}]
            for integration, devices in declared.items():
                for device in devices:
                    where = {"integration": integration, "mac": device["mac"]}
                    secret = secrets.get(integration, {}).get(device["mac"])
                    try:
                        problem = await ADAPTERS[integration].apply(self.hass, self.logger, device, secret)
                    except HomeAssistantError as error:
                        problem = str(error)
                    if problem is None:
                        missing.append(where)
                    elif problem:
                        failures.append(where | {"error": problem})
            report_unapplied(self.hass, SECTION, {"failures": failures, "missing": missing})
