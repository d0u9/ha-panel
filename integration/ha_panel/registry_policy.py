"""The administrator-authored areas, labels, and names, areas and labels of devices."""

import json

from .items import Items, item_changes
from .store import InvalidData, Section, valid_string
from .wanted import Area, Device, Label

SECTION = "registry"
FILE = "registry.json"
EMPTY = b'{"areas": {}, "labels": {}, "devices": []}'
DEVICE_REFS = {"identifier", "connection"}


def decode_registry(content):
    try:
        document = json.loads(content)
        if set(document) != {"areas", "labels", "devices"}:
            raise ValueError()
        for entries in (document["areas"], document["labels"]):
            for key, entry in entries.items():
                if not valid_string(key, r"[a-z0-9_]+") or not valid_named(entry):
                    raise ValueError()
        seen = set()
        for device in document["devices"]:
            validate_device(device, seen)
        return document
    except (ValueError, TypeError, KeyError, AttributeError) as error:
        raise InvalidData("Invalid registry configuration.") from error


def valid_named(entry):
    return (
        set(entry) <= {"name", "icon"}
        and isinstance(entry["name"], str) and entry["name"].strip() != ""
        and isinstance(entry.get("icon", ""), str)
    )


def validate_device(device, seen):
    ref = device["ref"]
    (kind, pair), = ref.items()
    if kind not in DEVICE_REFS or len(pair) != 2 or not all(isinstance(part, str) and part for part in pair):
        raise ValueError()
    if (kind, *pair) in seen or set(device) - {"ref", "name", "area_id", "labels"} or set(device) == {"ref"}:
        raise ValueError()
    seen.add((kind, *pair))
    if "name" in device and not (isinstance(device["name"], str) and device["name"].strip()):
        raise ValueError()
    if "area_id" in device and device["area_id"] is not None and not valid_string(device["area_id"], r"[a-z0-9_]+"):
        raise ValueError()
    # Without a label a device has no such field.
    if "labels" in device and not (isinstance(device["labels"], list) and device["labels"] and all(valid_string(label, r"[a-z0-9_]+") for label in device["labels"])):
        raise ValueError()


def validate_registry(content):
    decode_registry(content)


def decode(content):
    """Return the areas and labels, then the devices placed in them, each under a key that names its kind."""
    document = decode_registry(content)
    return (
        {f"area/{key}": entry for key, entry in document["areas"].items()}
        | {f"label/{key}": entry for key, entry in document["labels"].items()}
        | {device_key(device["ref"]): device_item(device) for device in document["devices"]}
    )


def device_item(device):
    """The order of the labels, and one named twice, mean nothing."""
    return {name: sorted(set(value)) if name == "labels" else value for name, value in device.items() if name != "ref"}


def device_key(ref):
    (kind, pair), = ref.items()
    return f"device/{kind}/{json.dumps(pair)}"


def device_ref(name):
    kind, _, pair = name.partition("/")
    return {kind: json.loads(pair)}


def title(key):
    kind, _, name = key.partition("/")
    # A device is known by its address, the last part of its reference.
    return f"{kind} {json.loads(name.partition('/')[2])[-1]}" if kind == "device" else f"{kind} {name}"


def encode(items):
    document = {"areas": {}, "labels": {}, "devices": []}
    for key, item in items.items():
        kind, _, name = key.partition("/")
        # Only a device's area may be declared as none.
        item = {field: value for field, value in item.items() if value is not None or field == "area_id"}
        if kind == "device":
            document["devices"] += [{"ref": device_ref(name)} | item] if item else []
        else:
            document[f"{kind}s"][name] = item
    return json.dumps(document).encode()


def area_reference(area_id):
    return SECTION, f"area/{area_id}"


def label_reference(label_id):
    return SECTION, f"label/{label_id}"


def references(_key, item):
    areas = [area_reference(item["area_id"])] if item.get("area_id") else []
    return areas + [label_reference(label) for label in item.get("labels") or []]


def belonging(device):
    """A device belongs to a label it has; it may be declared by any of its references."""
    return [device_key(ref) for ref in (device.ref, *device.others)], device.settings


def changes(before, after):
    """Removing an area or label removes its icon too, though only its name was declared."""
    return [change._replace(before={"icon": None} | change.before) if change.after is None and not change.key.startswith("device/") else change
            for change in item_changes(before, after)]


def wanted(change, _secrets):
    kind, _, name = change.key.partition("/")
    item = change.item
    if kind == "device":
        whole = change.before is None or change.after is None
        return Device(device_ref(name), item if whole else {field: item.get(field) for field in change.fields})
    return {"area": Area, "label": Label}[kind](name, item.get("name"), item.get("icon"), change.fields)


def fields(found):
    if isinstance(found, Device):
        return found.settings
    return {"name": found.name, "icon": found.icon}


ITEMS = Items(decode, encode, changes, wanted, fields, (Area, Label, Device), references=references, belonging=belonging, unique=lambda key: None if key.startswith("device/") else "name",
              title=title)
DEFINITION = Section(FILE, validate_registry, default=EMPTY, items=ITEMS)
