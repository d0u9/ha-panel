"""The administrator-authored entity settings, and which entities the panel hides."""

import json

from .items import Items, item_changes
from .registry_policy import area_reference, label_reference
from .store import InvalidData, Section, valid_string
from .wanted import WAITING, Area, EntitySetting, Label, starts_with_secret, valid_entity_id

SECTION = "entity-manager"
FILE = "entity-policy.json"
EMPTY = b"[]"
HIDDEN = "hidden"
BY_USER = {"hidden_by", "disabled_by"}


def decode_policy(content):
    try:
        rules = json.loads(content)
        if not isinstance(rules, list):
            raise ValueError()
        seen = set()
        for rule in rules:
            if isinstance(rule, dict) and "mqtt" in rule:
                raise InvalidData("Legacy MQTT rules must be migrated before loading.")
            validate_rule(rule, seen)
        return rules
    except InvalidData:
        raise
    except (ValueError, TypeError, KeyError, AttributeError) as error:
        raise InvalidData("Invalid entity policy.") from error


def validate_policy(content):
    decode_policy(content)


def validate_rule(rule, seen):
    ref = rule["ref"]
    keys = set(ref)
    if keys not in ({"entityId"}, {"domain", "platform", "uniqueId"}):
        raise ValueError()
    if any(not isinstance(value, str) or not value for value in ref.values()):
        raise ValueError()
    if "entityId" in ref and not valid_entity_id(ref["entityId"]):
        raise ValueError()
    if "domain" in ref and not valid_string(ref["domain"], r"[a-z0-9_]+"):
        raise ValueError()
    if starts_with_secret(ref.get("uniqueId", "")):
        # A phone's webhook ID: this document is exported, and every user may read it.
        raise InvalidData("A unique ID that starts with a secret is written with its device instead, as in example-phone/battery_level.")
    identity = tuple(sorted(ref.items()))
    if identity in seen or set(rule) - {"ref", "hidden", "settings"}:
        raise ValueError()
    seen.add(identity)
    if "hidden" in rule and rule["hidden"] is not True:
        raise ValueError()
    settings = rule.get("settings", {})
    if "entityId" in ref and settings:
        raise ValueError()
    for key, value in settings.items():
        if key in {"name", "icon", "area_id"} and (value is None or isinstance(value, str)):
            continue
        if key == "new_entity_id" and valid_entity_id(value) and value.split(".", 1)[0] == ref["domain"]:
            continue
        if key in BY_USER and value in (None, "user"):
            continue
        if key == "labels" and isinstance(value, list) and all(isinstance(label, str) and label for label in value):
            continue
        raise ValueError()


def subject_of(ref):
    return json.dumps(ref, sort_keys=True)


def decode(content):
    """Return one item per setting, since each can wait or fail alone, and one for being hidden in the panel."""
    items = {}
    for rule in decode_policy(content):
        ref = subject_of(rule["ref"])
        for field, value in rule.get("settings", {}).items():
            items[f"{ref}/{field}"] = {"value": sorted(value) if field == "labels" else value}
        if rule.get("hidden"):
            items[f"{ref}/{HIDDEN}"] = {"value": True}
    return items


def encode(items):
    rules = {}
    for key, item in items.items():
        ref, _, field = key.rpartition("/")
        rule = rules.setdefault(ref, {"ref": json.loads(ref)})
        if field == HIDDEN:
            rule["hidden"] = True
        else:
            rule.setdefault("settings", {})[field] = item["value"]
    return json.dumps(list(rules.values())).encode()


def wanted(change, _secrets):
    ref, _, field = change.key.rpartition("/")
    # Only the panel hides it; the home has no part in that.
    return None if field == HIDDEN else EntitySetting(json.loads(ref), field, change.item["value"])


def title(key):
    """Name a setting, or with a subject the entity alone."""
    subject, field = (key, "") if key.endswith("}") else key.rpartition("/")[::2]
    ref = json.loads(subject)
    entity = ref.get("entityId") or f"{ref['platform']} {ref['domain']} {ref['uniqueId']}"
    return f"{entity}, {field}" if field else entity


def references(key, item):
    field, value = key.rpartition("/")[2], item["value"]
    if field == "labels":
        return [label_reference(label) for label in value]
    return [area_reference(value)] if field == "area_id" and value else []


def fields(setting):
    # An integration or Home Assistant itself can hide and disable too, which nobody declares.
    known = setting.known and (setting.field not in BY_USER or setting.value in (None, "user"))
    return {"value": setting.value} if known else {}


def belonging(setting):
    return [f"{subject_of(setting.ref)}/{setting.field}"], {"value": setting.value}


def status(pending):
    """What the entity manager shows: the errors of each entity's settings, or the error of the whole document."""
    failures = {}
    for item in pending:
        if item.section != SECTION or item.state == WAITING:
            continue
        if not item.key:
            return {"failures": [], "error": item.reason}
        ref, _, field = item.key.rpartition("/")
        failures.setdefault(ref, {})[field] = item.reason
    return {"failures": [{"ref": json.loads(ref), "errors": errors} for ref, errors in failures.items()]}


ITEMS = Items(decode, encode, item_changes, wanted, fields, (EntitySetting, Area, Label), references=references, generated=lambda key: key.endswith("/new_entity_id"),
              unique=lambda key: "value" if key.endswith("/new_entity_id") else None, subject=lambda key: key.rpartition("/")[0],
              absent=lambda setting: not setting.known, belonging=belonging,
              sets=lambda key: ("value",) if key.endswith("/labels") else (), title=title)
DEFINITION = Section(FILE, validate_policy, default=EMPTY, public=True, items=ITEMS)
