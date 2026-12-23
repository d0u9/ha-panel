"""The Environment section: a floor plan image and the layout that places entities on it."""

import json

from .store import FILE_NAME, InvalidData, Section, valid_string
from .wanted import valid_entity_id

SECTION = "environment"
FILE = "layout.json"


def valid_size(value):
    return type(value) in (int, float) and value >= 1 and value % 1 == 0


def validate_layout(content):
    try:
        document = json.loads(content, parse_constant=lambda value: float("nan"))
        image = document["floorplan"]
        if not valid_string(image["file"], FILE_NAME):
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
    except InvalidData:
        # A ValueError itself, but it already says what is wrong.
        raise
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
        if not valid_entity_id(member) or member in refs:
            raise InvalidData("Invalid or duplicate entity reference.")
        refs.add(member)


DEFINITION = Section(FILE, validate_layout, public=True, asset_mime="image/")
