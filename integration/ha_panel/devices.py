"""Connect administrator-declared devices through each integration's adapter and HA's own flows."""

import asyncio
import json
import re

from homeassistant.config_entries import EVENT_FLOW_DISCOVERED, SIGNAL_CONFIG_ENTRY_CHANGED, SOURCE_IGNORE
from homeassistant.const import EVENT_HOMEASSISTANT_STARTED
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers.dispatcher import async_dispatcher_connect
from homeassistant.loader import IntegrationNotFound, async_get_integration

from . import esphome_adapter, generic_adapter, miio_adapter
from .credentials import read_credentials
from .flows import find_entry
from .ha.issues import report_unapplied
from .retry import PendingRetry
from .store import InvalidData, Section

SECTION = "devices"
FILE = "devices.json"
# Each adapter has valid(device) and async apply(hass, logger, domain, device, secret); an
# integration without one of its own gets the generic adapter.
ADAPTERS = {adapter.DOMAIN: adapter for adapter in (esphome_adapter, miio_adapter)}
MAC = r"([0-9a-f]{2}:){5}[0-9a-f]{2}"
INTEGRATION = r"[a-z0-9_]+"


def adapter_for(domain):
    return ADAPTERS.get(domain, generic_adapter)


def decode_devices(content):
    """Return {integration: devices}; each device is keyed by its MAC, written in either case, returned lower case."""
    try:
        document = json.loads(content)
        if all(re.fullmatch(INTEGRATION, name) and valid_devices(adapter_for(name), devices) for name, devices in document.items()):
            return {name: [device | {"mac": device["mac"].lower()} for device in devices] for name, devices in document.items()}
    except (ValueError, TypeError, AttributeError) as error:
        raise InvalidData("Invalid device configuration.") from error
    raise InvalidData("Invalid device configuration.")


def valid_devices(adapter, devices):
    macs = [device["mac"].lower() for device in devices if isinstance(device, dict) and isinstance(device.get("mac"), str)]
    return (
        isinstance(devices, list)
        and len(macs) == len(devices) == len(set(macs))
        and all(re.fullmatch(MAC, mac) for mac in macs)
        and all(adapter.valid(device) for device in devices)
    )


def validate(content):
    decode_devices(content)


def required_secrets(content, hass=None):
    return [f"{domain}/{device['mac']}" for domain, devices in decode_devices(content).items()
            for device in devices if adapter_for(domain).requires_secret(
                device, find_entry(hass, domain, device["mac"]) if hass else None)]


DEFINITION = Section(FILE, validate, default=b"{}", required_secrets=required_secrets)


def export_document(hass, content):
    declared = decode_devices(content)
    return json.dumps({domain: [adapter_for(domain).export_device(device, find_entry(hass, domain, device["mac"]))
                               for device in devices] for domain, devices in declared.items()}, sort_keys=True).encode()


def definition(hass):
    return DEFINITION._replace(required_secrets=lambda content: required_secrets(content, hass), export_document=lambda content: export_document(hass, content))


class DevicePolicy:
    """Reconcile every declared device on startup, discovery, entry changes and saves."""

    def __init__(self, hass, store, logger, credentials):
        self.hass = hass
        self.store = store
        self.logger = logger
        self.credentials = credentials
        self.lock = asyncio.Lock()
        # HA sends no event when a device added by address comes online, so a waiting device is retried.
        self.retry_timer = PendingRetry(hass, self.reconcile)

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
                known = await self.known(integration)
                for device in devices:
                    where = {"integration": integration, "mac": device["mac"]}
                    problem = await self.apply(integration, device, secrets) if known else "No such integration."
                    if problem is None:
                        missing.append(where)
                    elif problem:
                        failures.append(where | {"error": problem})
            report_unapplied(self.hass, SECTION, {"failures": failures, "missing": missing})
            self.retry_timer.update(bool(missing))

    async def known(self, integration):
        try:
            await async_get_integration(self.hass, integration)
        except IntegrationNotFound:
            return False
        return True

    async def apply(self, integration, device, secrets):
        """Return "" once applied, None while the device is missing, else the problem."""
        entry = find_entry(self.hass, integration, device["mac"])
        if entry is not None and entry.source == SOURCE_IGNORE:
            return "Ignored in HA."
        secret = {mac.lower(): value for mac, value in secrets.get(integration, {}).items()}.get(device["mac"])
        try:
            return await adapter_for(integration).apply(self.hass, self.logger, integration, device, secret)
        except HomeAssistantError as error:
            return str(error)
