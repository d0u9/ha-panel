"""The administrator-authored entity settings, and which entities the panel hides.

A document names an entity <domain>/<platform>/<unique ID>, or by its entity ID when it has no unique ID.
"""

import json

from .items import Items, item_changes
from .registry_policy import references
from .store import InvalidData, Section, valid_string
from .wanted import WAITING, Area, EntitySetting, Label, starts_with_secret, valid_entity_id

SECTION = "entities"
FILE = "entities.json"
HIDDEN = "hidden"
BY_USER = {"hidden_by", "disabled_by"}
TEXTS = {"name", "icon", "area_id"}
SETTINGS = TEXTS | BY_USER | {"new_entity_id", "labels"}


def reference(name):
    """Return what the home finds the entity by; a unique ID may hold a slash, an entity ID has none."""
    if "/" not in name:
        return {"entityId": name}
    domain, platform, unique_id = name.split("/", 2)
    return {"domain": domain, "platform": platform, "uniqueId": unique_id}


def name_of(ref):
    return "/".join(ref.values())


def decode_policy(content):
    try:
        document = json.loads(content)
        for name, entity in document.items():
            check_entity(reference(name), entity)
        return document
    except InvalidData:
        raise
    except (ValueError, TypeError, KeyError, AttributeError) as error:
        raise InvalidData("Invalid entity policy.") from error


def validate_policy(content):
    decode_policy(content)


def check_entity(ref, entity):
    if "entityId" in ref:
        valid = valid_entity_id(ref["entityId"]) and set(entity) <= {HIDDEN}
    else:
        valid = all(ref.values()) and valid_string(ref["domain"], r"[a-z0-9_]+")
    if starts_with_secret(ref.get("uniqueId", "")):
        # A phone's webhook ID: this document is exported, and every user may read it.
        raise InvalidData("A unique ID that starts with a secret is written with its device instead, as in example-phone/battery_level.")
    if not valid or not isinstance(entity, dict) or not all(valid_field(ref, field, value) for field, value in entity.items()):
        raise ValueError()


def valid_field(ref, field, value):
    if field == HIDDEN:
        return value is True
    if field in TEXTS:
        return value is None or isinstance(value, str)
    if field in BY_USER:
        return value in (None, "user")
    if field == "labels":
        return isinstance(value, list) and all(isinstance(label, str) and label for label in value)
    return field == "new_entity_id" and valid_entity_id(value) and value.split(".", 1)[0] == ref["domain"]


def setting_key(field, name):
    return f"{field}:{name}"


def decode(content):
    """Return one item per setting, since each can wait or fail alone, and one for being hidden in the panel."""
    return {setting_key(field, name): {"value": sorted(value) if field == "labels" else value}
            for name, entity in decode_policy(content).items() for field, value in entity.items()}


def encode(items):
    document = {}
    for key, item in items.items():
        field, _, name = key.partition(":")
        document.setdefault(name, {})[field] = item["value"]
    return json.dumps(document).encode()


def field_of(key):
    return key.partition(":")[0]


def subject(key):
    return key.partition(":")[2]


def wanted(change, _secrets):
    # Only the panel hides it; the home has no part in that.
    return None if field_of(change.key) == HIDDEN else EntitySetting(reference(subject(change.key)), field_of(change.key), change.item["value"])


def title(key):
    """Name a setting, or with a subject the entity alone."""
    field = field_of(key) if field_of(key) in SETTINGS | {HIDDEN} else ""
    ref = reference(subject(key) if field else key)
    entity = ref.get("entityId") or f"{ref['platform']} {ref['domain']} {ref['uniqueId']}"
    return f"{entity}, {field}" if field else entity


def fields(setting):
    # An integration or Home Assistant itself can hide and disable too, which nobody declares.
    known = setting.known and (setting.field not in BY_USER or setting.value in (None, "user"))
    return {"value": setting.value} if known else {}


def belonging(setting):
    return [setting_key(setting.field, name_of(setting.ref))], {"value": setting.value}


def status(pending):
    """What the entity manager shows: the errors of each entity's settings, or the error of the whole document."""
    failures = {}
    for item in pending:
        if item.section != SECTION or item.state == WAITING:
            continue
        if not item.key:
            return {"failures": {}, "error": item.reason}
        failures.setdefault(subject(item.key), {})[field_of(item.key)] = item.reason
    return {"failures": failures}


ITEMS = Items(decode, encode, item_changes, wanted, fields, (EntitySetting, Area, Label), references=lambda key, item: references({field_of(key): item["value"]}),
              generated=lambda key: field_of(key) == "new_entity_id", unique=lambda key: "value" if field_of(key) == "new_entity_id" else None, subject=subject,
              absent=lambda setting: not setting.known, belonging=belonging, sets=lambda key: ("value",) if field_of(key) == "labels" else (), title=title)
DEFINITION = Section(FILE, validate_policy, default=b"{}", public=True, items=ITEMS)
