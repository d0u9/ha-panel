"""Connect administrator-declared devices to the home's integrations."""

import asyncio
from functools import partial
import json
import re

from . import esphome_adapter, generic_adapter, miio_adapter
from .credentials import read_credentials
from .retry import PendingRetry
from .store import InvalidData, Section
from .wanted import FAILED, WAITING, ConnectedDevice, Outcome

SECTION = "devices"
FILE = "devices.json"
# Each adapter has valid(device), requires_secret and export_device(device, keyed), and NO_SECRET when it can
# require one; an integration without one of its own gets the generic adapter.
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


def keyed_devices(home):
    return {(device.integration, device.mac) for device in home.current(ConnectedDevice) if device.keyed}


def required_secrets(home, content):
    keyed = keyed_devices(home)
    return [f"{name}/{device['mac']}" for name, devices in decode_devices(content).items()
            for device in devices if adapter_for(name).requires_secret(device, (name, device["mac"]) in keyed)]


def export_document(home, content):
    keyed = keyed_devices(home)
    return json.dumps({name: [adapter_for(name).export_device(device, (name, device["mac"]) in keyed) for device in devices]
                       for name, devices in decode_devices(content).items()}, sort_keys=True).encode()


def definition(home):
    return Section(FILE, validate, default=b"{}", required_secrets=partial(required_secrets, home), export_document=partial(export_document, home))


class DevicePolicy:
    """Reconcile every declared device on startup, discovery, connection changes and saves."""

    def __init__(self, home, store, logger, credentials, retry_seconds):
        self.home = home
        self.store = store
        self.logger = logger
        self.credentials = credentials
        self.lock = asyncio.Lock()
        # Nothing reports a device added by address coming online, so a waiting device is retried.
        self.retry_timer = PendingRetry(retry_seconds, self.reconcile)

    def register(self):
        self.home.watch((ConnectedDevice,), self.reconcile)

    async def reconcile(self):
        async with self.lock:
            failures, waiting = [], False
            try:
                content, _, _ = await asyncio.to_thread(self.store.read, SECTION, FILE)
                declared = decode_devices(content)
                secrets = await asyncio.to_thread(read_credentials, self.credentials)
            except ValueError as error:
                declared, failures = {}, [{"error": str(error)}]
            for integration, devices in declared.items():
                known = {mac.lower(): value for mac, value in secrets.get(integration, {}).items()}
                for device in devices:
                    outcome = await self.connect(integration, device, known.get(device["mac"]))
                    where = {"integration": integration, "mac": device["mac"]}
                    if outcome.state == WAITING:
                        waiting = True
                    elif outcome.state == FAILED:
                        failures.append(where | {"error": outcome.reason})
                    elif outcome.change:
                        self.logger.info("Device changed", extra=where | {"change": outcome.change})
            self.home.report(SECTION, failures)
            self.retry_timer.update(waiting)

    async def connect(self, integration, device, secret):
        adapter = adapter_for(integration)
        if secret is None and adapter.requires_secret(device, (integration, device["mac"]) in keyed_devices(self.home)):
            return Outcome(FAILED, adapter.NO_SECRET)
        settings = {field: value for field, value in device.items() if field != "mac"}
        return await self.home.ensure(ConnectedDevice(integration, device["mac"], settings, secret))
