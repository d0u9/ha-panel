"""Apply administrator-authored entity settings."""

import asyncio
import json

from .store import InvalidData, Section, valid_string
from .wanted import FAILED, WAITING, Area, EntitySetting, Label, valid_entity_id

SECTION = "entity-manager"
FILE = "entity-policy.json"
EMPTY = b"[]"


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
        if key in {"hidden_by", "disabled_by"} and value in (None, "user"):
            continue
        if key == "labels" and isinstance(value, list) and all(isinstance(label, str) and label for label in value):
            continue
        raise ValueError()


DEFINITION = Section(FILE, validate_policy, default=EMPTY, public=True)


class EntityPolicy:
    def __init__(self, home, store):
        self.home = home
        self.store = store
        self.lock = asyncio.Lock()
        self.status = {"failures": [], "missing": []}
        self.listeners = set()

    def register(self):
        self.home.watch((EntitySetting, Area, Label), self.reconcile)

    async def reconcile(self):
        async with self.lock:
            content, _, _ = await asyncio.to_thread(self.store.read, SECTION, FILE)
            try:
                rules = decode_policy(content)
            except InvalidData as error:
                self.publish({"failures": [], "missing": [], "error": str(error)})
                return
            failures, missing = [], []
            for rule in rules:
                ref = rule["ref"]
                outcomes = {field: await self.home.ensure(EntitySetting(ref, field, value)) for field, value in rule.get("settings", {}).items()}
                if any(outcome.state == WAITING for outcome in outcomes.values()):
                    missing.append(ref)
                errors = {field: outcome.reason for field, outcome in outcomes.items() if outcome.state == FAILED}
                if errors:
                    failures.append({"ref": ref, "errors": errors})
            self.publish({"failures": failures, "missing": missing})

    def publish(self, status):
        # Every run reports: an issue stored by an earlier HA run clears on the first clean run.
        self.home.report(SECTION, [{"error": status["error"]}] if "error" in status else status["failures"])
        if status == self.status:
            return
        self.status = status
        for listener in tuple(self.listeners):
            listener(status)

    def subscribe(self, listener):
        self.listeners.add(listener)
        listener(self.status)
        return lambda: self.listeners.discard(listener)
