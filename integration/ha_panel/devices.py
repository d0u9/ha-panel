"""The devices an administrator declares: how the home connects to one, and its name, area and labels.

A document names each device by an identifier. Its address, the ref, says which device that is, so a new identifier
for a known address is a new name and no new device. The parts of a device wait or fail on their own, so each is an item.
"""

import json
import re

from . import esphome_adapter, generic_adapter, miio_adapter
from .items import Items, item_changes
from .registry_policy import ID, references
from .store import InvalidData, Section, valid_string
from .wanted import Area, ConnectedDevice, Device, Label, valid_mac

SECTION = "devices"
FILE = "devices.json"
# Each adapter has valid(device) and requires_secret(device); an integration without one of its own gets the generic adapter.
ADAPTERS = {adapter.DOMAIN: adapter for adapter in (esphome_adapter, miio_adapter)}
INTEGRATION = r"[a-z0-9_]+"
REFS = {"identifier", "connection"}
PLACEMENT = {"name", "area_id", "labels"}
# How the home writes the address of a connection of these types.
WRITTEN = {"mac": str.lower, "bluetooth": str.upper}
# The parts of a device, each the start of its item's key.
PLACED, CONNECTED, NAMED = "placement/", "connection/", "identifier/"


def adapter_for(domain):
    return ADAPTERS.get(domain, generic_adapter)


def canonical(ref):
    """Return the reference as the home writes it; the case of a MAC address means nothing."""
    (kind, (first, second)), = ref.items()
    if kind not in REFS or not all(isinstance(part, str) and part for part in (first, second)):
        raise ValueError()
    return {kind: [first, WRITTEN.get(first, str)(second) if kind == "connection" else second]}


def ref_key(ref):
    (kind, pair), = ref.items()
    return f"{kind}/{json.dumps(pair)}"


def ref_of(key):
    """Return the reference in the key of a placement or an identifier."""
    _, kind, pair = key.split("/", 2)
    return {kind: json.loads(pair)}


def made_up_name(ref):
    """Return the identifier of a device that nobody gave one."""
    (kind, pair), = ref.items()
    return "/".join((kind, *pair))


def decode_devices(content):
    """Return {identifier: device} with each reference as the home writes it."""
    try:
        document, seen = {}, set()
        for name, device in json.loads(content).items():
            ref = canonical(device["ref"])
            if not name.strip() or ref_key(ref) in seen or set(device) == {"ref"}:
                raise ValueError()
            seen.add(ref_key(ref))
            check_placement(device)
            check_connection(device, ref)
            document[name] = device | {"ref": ref}
        return document
    except (ValueError, TypeError, KeyError, AttributeError) as error:
        raise InvalidData("Invalid device configuration.") from error


def check_placement(device):
    # None gives the device its own name back, also when the other one was set in the home.
    if device.get("name") is not None and not (isinstance(device["name"], str) and device["name"].strip()):
        raise ValueError()
    if device.get("area_id") is not None and not valid_string(device["area_id"], ID):
        raise ValueError()
    if "labels" in device and not (isinstance(device["labels"], list) and all(valid_string(label, ID) for label in device["labels"])):
        raise ValueError()


def check_connection(device, ref):
    settings = connection_settings(device)
    if "integration" not in device:
        if settings:
            raise ValueError()
        return
    if not valid_string(device["integration"], INTEGRATION) or not valid_mac(mac_of(ref)) or "mac" in settings:
        raise ValueError()
    if not adapter_for(device["integration"]).valid(settings | {"mac": mac_of(ref)}):
        raise ValueError()


def mac_of(ref):
    return ref["connection"][1].lower()


def connection_settings(device):
    return {field: value for field, value in device.items() if field not in PLACEMENT | {"ref", "integration"}}


def validate(content):
    decode_devices(content)


def decode(content):
    """Return the parts of each device. The connection comes after the placement, so it is removed first and the home remembers the placement."""
    items = {}
    for name, device in decode_devices(content).items():
        ref = device["ref"]
        if name != made_up_name(ref):
            items[NAMED + ref_key(ref)] = {"identifier": name}
        # The order of the labels, and one named twice, mean nothing.
        placement = {field: sorted(set(value)) or None if field == "labels" else value for field, value in device.items() if field in PLACEMENT}
        if placement:
            items[PLACED + ref_key(ref)] = placement
        if "integration" in device:
            items[f"{CONNECTED}{device['integration']}/{mac_of(ref)}"] = connection_settings(device)
    return items


def encode(items):
    """Put the parts of each device together; an identifier alone is no device."""
    names = {ref_key(ref_of(key)): item["identifier"] for key, item in items.items() if key.startswith(NAMED)}
    refs = {}
    for key in items:
        if not key.startswith(CONNECTED) and "connection" in (ref := ref_of(key)):
            refs[mac_of(ref)] = ref
    devices = {}
    for key, item in items.items():
        if key.startswith(CONNECTED):
            integration, mac = connection_of(key)
            ref, found = refs.get(mac, {"connection": ["mac", mac]}), {"integration": integration} | {field: value for field, value in item.items() if value is not None}
        elif key.startswith(PLACED):
            # Only an area may be declared as none.
            ref, found = ref_of(key), {field: value for field, value in item.items() if value is not None or field == "area_id"}
        else:
            continue
        if found:
            devices[ref_key(ref)] = devices.get(ref_key(ref), {"ref": ref}) | found
    document = {}
    for key, device in devices.items():
        name = names.get(key)
        document[name if name and name not in document else made_up_name(device["ref"])] = device
    return json.dumps(document).encode()


def connection_of(key):
    """Return the integration and the MAC, which also name the secret."""
    return key.removeprefix(CONNECTED).split("/")


def secrets(key, item):
    if not key.startswith(CONNECTED):
        return {}
    return {key.removeprefix(CONNECTED): adapter_for(connection_of(key)[0]).requires_secret(item)}


def wanted(change, secrets):
    whole = change.before is None or change.after is None
    if change.key.startswith(CONNECTED):
        fields = None if change.before is None else change.fields | ({"secret"} if change.secret else set())
        return ConnectedDevice(*connection_of(change.key), change.item, secrets.get(change.key.removeprefix(CONNECTED)), fields)
    if change.key.startswith(PLACED):
        return Device(ref_of(change.key), change.item if whole else {field: change.item.get(field) for field in change.fields})
    # Only the documents have the identifier.
    return None


def fields(device):
    return device.settings


def belonging(device):
    """A device belongs to a label it has and may be declared by any of its references."""
    return [PLACED + ref_key(ref) for ref in (device.ref, *device.others)], device.settings


def made_up(field, value):
    """Home Assistant takes from the firmware that a Bluetooth proxy listens passively."""
    return (field, value) == ("bluetooth_scanning_mode", "passive")


def concern(declared, device):
    """A Bluetooth proxy that is passive though nobody declared it."""
    return {"name": device.title} if isinstance(device, ConnectedDevice) and ITEMS.by_itself(declared, device.settings) else None


def title(key):
    # A device is known by its address, the last part of its reference.
    return key.removeprefix(CONNECTED) if key.startswith(CONNECTED) else f"device {next(iter(ref_of(key).values()))[-1]}"


ITEMS = Items(decode, encode, item_changes, wanted, fields, (ConnectedDevice, Device, Area, Label), secrets, concern=concern, concerned=(ConnectedDevice,), concern_kind="passive_proxy",
              left_out=lambda device: device.left_out if isinstance(device, ConnectedDevice) else (), made_up=made_up, title=title,
              references=lambda _key, item: references(item), belonging=belonging, sets=lambda key: ("labels",) if key.startswith(PLACED) else ())
DEFINITION = Section(FILE, validate, default=b"{}", items=ITEMS)
