"""The Environment section: a floor plan image and the layout that places entities on it."""

import json

from .store import InvalidData, Section, valid_string

SECTION = "environment"
FILE = "layout.json"


def valid_size(value):
    return type(value) in (int, float) and value >= 1 and value % 1 == 0


def validate_layout(content):
    try:
        document = json.loads(content, parse_constant=lambda value: float("nan"))
        image = document["floorplan"]
        if not valid_string(image["file"], r"[A-Za-z0-9_-][A-Za-z0-9._-]*\.[A-Za-z0-9]+"):
            raise InvalidData("Invalid image filename.")
        if any(not valid_size(image[key]) for key in ("width", "height")):
            raise InvalidData("Invalid image dimensions.")
        items = document["items"]
        if not isinstance(items, list):
            raise InvalidData("Invalid markers.")
        ids, refs = set(), set()
        for item in items:
            validate_marker(item, ids, refs)
        json.dumps(document, allow_nan=False)
    except (KeyError, TypeError, ValueError) as error:
        raise InvalidData("Invalid layout.") from error
    return image["file"]


def validate_marker(item, ids, refs):
    marker = item["id"]
    if not valid_string(marker, r"[a-z0-9-]+") or marker in ids:
        raise InvalidData("Invalid or duplicate marker ID.")
    ids.add(marker)
    name = item["name"]
    if name is not None and (not isinstance(name, str) or not name.strip()):
        raise InvalidData("Invalid marker name.")
    if any(type(item[key]) not in (int, float) or not 0 <= item[key] <= 1 for key in ("x", "y")):
        raise InvalidData("Invalid marker coordinates.")
    members = item["refs"]
    if not isinstance(members, list) or not members:
        raise InvalidData("Missing marker references.")
    for member in members:
        if not valid_string(member, r"[a-z0-9_]+\.[a-z0-9_]+") or len(member) > 255 or member in refs:
            raise InvalidData("Invalid or duplicate entity reference.")
        refs.add(member)


DEFINITION = Section(FILE, validate_layout, asset_mime="image/")
