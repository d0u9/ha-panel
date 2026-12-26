"""The devices an administrator declares for the home's integrations to connect to."""

import json
import re

from . import esphome_adapter, generic_adapter, miio_adapter
from .items import Items, item_changes
from .store import InvalidData, Section
from .wanted import ConnectedDevice, valid_mac

SECTION = "devices"
FILE = "devices.json"
# Each adapter has valid(device) and requires_secret(device); an integration without one of its own gets the generic adapter.
ADAPTERS = {adapter.DOMAIN: adapter for adapter in (esphome_adapter, miio_adapter)}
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
        and all(valid_mac(mac) for mac in macs)
        and all(adapter.valid(device) for device in devices)
    )


def validate(content):
    decode_devices(content)


def secrets(key, device):
    return {key: adapter_for(key.partition("/")[0]).requires_secret(device)}


def decode(content):
    """Return each device under its integration and MAC, which also name its secret."""
    return {f"{integration}/{device['mac']}": {field: value for field, value in device.items() if field != "mac"}
            for integration, devices in decode_devices(content).items() for device in devices}


def encode(items):
    document = {}
    for key, item in items.items():
        integration, _, mac = key.partition("/")
        document.setdefault(integration, []).append({"mac": mac} | {field: value for field, value in item.items() if value is not None})
    return json.dumps(document).encode()


def wanted(change, secrets):
    integration, _, mac = change.key.partition("/")
    fields = None if change.before is None else change.fields | ({"secret"} if change.secret else set())
    return ConnectedDevice(integration, mac, change.item, secrets.get(change.key), fields)


def fields(device):
    return device.settings


def made_up(field, value):
    """Home Assistant takes from the firmware that a Bluetooth proxy listens passively."""
    return (field, value) == ("bluetooth_scanning_mode", "passive")


def concern(declared, device):
    """A Bluetooth proxy that is passive though nobody declared it."""
    return {"name": device.title} if ITEMS.by_itself(declared, device.settings) else None


ITEMS = Items(decode, encode, item_changes, wanted, fields, (ConnectedDevice,), secrets, concern=concern, concern_kind="passive_proxy",
              left_out=lambda device: device.left_out, made_up=made_up)
DEFINITION = Section(FILE, validate, default=b"{}", items=ITEMS)
