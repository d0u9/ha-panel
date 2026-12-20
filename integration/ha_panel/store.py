"""Own panel files and atomic, conditional writes."""

from hashlib import sha256
import json
import mimetypes
import os
from pathlib import Path
import re
import tempfile
from threading import Lock
from typing import NamedTuple, Callable


class Conflict(Exception):
    """The file has changed since the caller read it."""


class InvalidData(ValueError):
    """The document does not meet its declared contract."""


def revision(content):
    return '"' + sha256(content).hexdigest() + '"'


def valid_string(value, pattern):
    return isinstance(value, str) and re.fullmatch(pattern, value) is not None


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


POLICY_SECTION = "entity-manager"
POLICY_FILE = "entity-policy.json"
EMPTY_POLICY = b"[]"


def decode_policy(content):
    try:
        rules = json.loads(content)
        if not isinstance(rules, list):
            raise ValueError()
        seen, topics = set(), set()
        for rule in rules:
            validate_rule(rule, seen)
            mqtt = rule.get("mqtt")
            if mqtt and mqtt["enabled"]:
                if mqtt["topic"] in topics:
                    raise ValueError("Duplicate MQTT topic.")
                topics.add(mqtt["topic"])
        return rules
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
    if "entityId" in ref and not valid_string(ref["entityId"], r"[a-z0-9_]+\.[a-z0-9_]+"):
        raise ValueError()
    if "domain" in ref and not valid_string(ref["domain"], r"[a-z0-9_]+"):
        raise ValueError()
    identity = tuple(sorted(ref.items()))
    if identity in seen or set(rule) - {"ref", "hidden", "settings", "mqtt"}:
        raise ValueError()
    seen.add(identity)
    if "hidden" in rule and rule["hidden"] is not True:
        raise ValueError()
    if "mqtt" in rule:
        validate_mqtt(rule["mqtt"])
    settings = rule.get("settings", {})
    if "entityId" in ref and settings:
        raise ValueError()
    for key, value in settings.items():
        if key in {"name", "icon", "area_id"} and (value is None or isinstance(value, str)):
            continue
        if key == "new_entity_id" and valid_string(value, r"[a-z0-9_]+\.[a-z0-9_]+") and value.split(".", 1)[0] == ref["domain"]:
            continue
        if key in {"hidden_by", "disabled_by"} and value in (None, "user"):
            continue
        if key == "labels" and isinstance(value, list) and all(isinstance(label, str) and label for label in value):
            continue
        raise ValueError()


def positive_seconds(value):
    return type(value) is int and 0 < value <= 9007199254740991


def valid_mqtt_topic(value):
    return isinstance(value, str) and bool(value) and not any(
        char in value for char in ("+", "#", "\0")
    ) and len(value.encode("utf-8")) <= 65535


def validate_mqtt(rule):
    if set(rule) != {"enabled", "topic", "attributeNames", "trigger", "qos", "retain", "historySeconds"}:
        raise ValueError()
    if type(rule["enabled"]) is not bool or type(rule["retain"]) is not bool:
        raise ValueError()
    if not valid_mqtt_topic(rule["topic"]) and not (not rule["enabled"] and rule["topic"] == ""):
        raise ValueError()
    if type(rule["qos"]) is not int or rule["qos"] not in (0, 1, 2):
        raise ValueError()
    attributes = rule["attributeNames"]
    if not isinstance(attributes, list) or not all(isinstance(value, str) and value for value in attributes) or len(set(attributes)) != len(attributes):
        raise ValueError()
    history = rule["historySeconds"]
    if not isinstance(history, list) or not all(positive_seconds(value) for value in history) or len(set(history)) != len(history):
        raise ValueError()
    trigger = rule["trigger"]
    if trigger == {"kind": "change"}:
        return
    if set(trigger) != {"kind", "seconds"} or trigger["kind"] != "interval" or not positive_seconds(trigger["seconds"]):
        raise ValueError()


class Section(NamedTuple):
    document: str
    validate: Callable
    default: bytes | None = None
    asset_mime: str | None = None


SECTIONS = {
    "environment": Section("layout.json", validate_layout, asset_mime="image/"),
    POLICY_SECTION: Section(POLICY_FILE, validate_policy, default=EMPTY_POLICY),
}


class PanelStore:
    def __init__(self, root):
        self.root = Path(root).absolute()
        self.lock = Lock()

    def path(self, section, filename):
        definition = SECTIONS.get(section)
        if definition is None or not valid_string(filename, r"[A-Za-z0-9_-][A-Za-z0-9._-]*\.[A-Za-z0-9]+"):
            raise FileNotFoundError(filename)
        mime = mimetypes.guess_type(filename)[0]
        if filename != definition.document and not (definition.asset_mime and mime and mime.startswith(definition.asset_mime)):
            raise FileNotFoundError(filename)
        path = self.root / section / filename
        if path.resolve() != path:
            raise FileNotFoundError(filename)
        return path

    def read(self, section, filename):
        path = self.path(section, filename)
        definition = SECTIONS[section]
        if path.is_file():
            content = path.read_bytes()
        elif not path.exists() and filename == definition.document and definition.default is not None:
            content = definition.default
        else:
            raise FileNotFoundError(filename)
        mime = mimetypes.guess_type(path.name)[0]
        return content, revision(content), mime

    def save(self, section, filename, content, expected):
        definition = SECTIONS.get(section)
        if definition is None or filename != definition.document:
            raise FileNotFoundError(filename)
        with self.lock:
            path = self.path(section, filename)
            _, current, _ = self.read(section, filename)
            if current != expected:
                raise Conflict()
            asset = definition.validate(content)
            if asset is not None:
                _, _, mime = self.read(section, asset)
                if not mime or not definition.asset_mime or not mime.startswith(definition.asset_mime):
                    raise InvalidData("Document must reference an allowed asset.")
            self.ensure_directory(path.parent)
            self.atomic_write(path, content)
            return revision(content)

    def ensure_directory(self, path):
        if path.is_dir():
            return
        if path != self.root:
            self.ensure_directory(path.parent)
        path.mkdir(exist_ok=True)
        self.sync_directory(path.parent)

    @staticmethod
    def sync_directory(path):
        directory = os.open(path, os.O_RDONLY | os.O_DIRECTORY)
        try:
            os.fsync(directory)
        finally:
            os.close(directory)

    @staticmethod
    def atomic_write(path, content):
        fd, temporary = tempfile.mkstemp(dir=path.parent)
        try:
            with os.fdopen(fd, "wb") as stream:
                stream.write(content)
                stream.flush()
                os.fsync(stream.fileno())
            os.replace(temporary, path)
            PanelStore.sync_directory(path.parent)
        finally:
            if os.path.exists(temporary):
                os.unlink(temporary)
