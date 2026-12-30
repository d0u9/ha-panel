"""The administrator-authored areas and labels, each a section of its own."""

from functools import partial
import json

from .items import Items, item_changes
from .store import InvalidData, Section, valid_string
from .wanted import Area, Label

AREAS, LABELS = "areas", "labels"
EMPTY = b"{}"
ID = r"[a-z0-9_]+"
# What each has besides a name.
LOOKS = {AREAS: ("icon",), LABELS: ("icon", "color")}


def decode(section, content):
    try:
        document = json.loads(content)
        if all(valid_string(key, ID) and valid_named(entry, LOOKS[section]) for key, entry in document.items()):
            return document
    except (ValueError, TypeError, KeyError, AttributeError) as error:
        raise InvalidData(f"Invalid configuration of {section}.") from error
    raise InvalidData(f"Invalid configuration of {section}.")


def valid_named(entry, looks):
    return (
        set(entry) <= {"name", *looks}
        and isinstance(entry["name"], str) and entry["name"].strip() != ""
        and isinstance(entry.get("icon", ""), str)
        and ("color" not in entry or valid_string(entry["color"], r"#[0-9a-fA-F]{6}|[a-z]+(-[a-z]+)*"))
    )


def validate(section, content):
    decode(section, content)


def encode(items):
    return json.dumps({key: {field: value for field, value in item.items() if value is not None} for key, item in items.items()}).encode()


def area_reference(area_id):
    return AREAS, area_id


def label_reference(label_id):
    return LABELS, label_id


def references(item):
    """Return the area and the labels something is given."""
    areas = [area_reference(item["area_id"])] if item.get("area_id") else []
    return areas + [label_reference(label) for label in item.get("labels") or []]


def belonging(label):
    return [label.id], fields(LABELS, label)


def changes(section, before, after):
    """Removing one removes its looks too, though only its name was declared."""
    return [change._replace(before=dict.fromkeys(LOOKS[section]) | change.before) if change.after is None else change for change in item_changes(before, after)]


def wanted_area(change, _secrets):
    return Area(change.key, change.item.get("name"), change.item.get("icon"), change.fields)


def wanted_label(change, _secrets):
    return Label(change.key, change.item.get("name"), change.item.get("icon"), change.fields, change.item.get("color"))


def fields(section, found):
    return {field: getattr(found, field) for field in ("name", *LOOKS[section])}


def items(section, wanted, kind, noun, **more):
    return Items(partial(decode, section), encode, partial(changes, section), wanted, partial(fields, section), (kind,), unique=lambda _key: "name", title=lambda key: f"{noun} {key}", **more)


ITEMS = {AREAS: items(AREAS, wanted_area, Area, "area"), LABELS: items(LABELS, wanted_label, Label, "label", belonging=belonging, whole=(Label,))}
DEFINITIONS = {section: Section(f"{section}.json", partial(validate, section), default=EMPTY, items=ITEMS[section]) for section in ITEMS}
