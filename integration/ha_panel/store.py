"""Own panel files and atomic, conditional writes."""

from hashlib import sha256
import json
import mimetypes
import os
from pathlib import Path
import re
import tempfile
import zipfile
from io import BytesIO
import ipaddress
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
    if "entityId" in ref and not valid_string(ref["entityId"], r"[a-z0-9_]+\.[a-z0-9_]+"):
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
        if key == "new_entity_id" and valid_string(value, r"[a-z0-9_]+\.[a-z0-9_]+") and value.split(".", 1)[0] == ref["domain"]:
            continue
        if key in {"hidden_by", "disabled_by"} and value in (None, "user"):
            continue
        if key == "labels" and isinstance(value, list) and all(isinstance(label, str) and label for label in value):
            continue
        raise ValueError()


REGISTRY_SECTION = "registry"
REGISTRY_FILE = "registry.json"
EMPTY_REGISTRY = b'{"areas": {}, "labels": {}, "devices": []}'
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
    if (kind, *pair) in seen or set(device) - {"ref", "name", "area_id"} or set(device) == {"ref"}:
        raise ValueError()
    seen.add((kind, *pair))
    if "name" in device and not (isinstance(device["name"], str) and device["name"].strip()):
        raise ValueError()
    if "area_id" in device and device["area_id"] is not None and not valid_string(device["area_id"], r"[a-z0-9_]+"):
        raise ValueError()


def validate_registry(content):
    decode_registry(content)


HTTP_SECTION = "http"
HTTP_FILE = "http.json"
EMPTY_HTTP = b"{}"
HTTP_FIELDS = {"use_x_forwarded_for", "trusted_proxies"}


def decode_http(content):
    """Return the declared proxy settings; an empty object leaves HA's HTTP settings alone."""
    try:
        document = json.loads(content)
        if document == {}:
            return document
        proxies = document["trusted_proxies"]
        if set(document) != HTTP_FIELDS or not isinstance(document["use_x_forwarded_for"], bool):
            raise ValueError()
        # HA stores each network in this canonical form, so declared and stored values compare exactly.
        if not isinstance(proxies, list) or any(str(ipaddress.ip_network(proxy)) != proxy for proxy in proxies):
            raise ValueError()
        return document
    except (ValueError, TypeError, KeyError, AttributeError) as error:
        raise InvalidData("Invalid HTTP configuration.") from error


def validate_http(content):
    decode_http(content)


ESPHOME_SECTION = "esphome"
ESPHOME_FILE = "esphome.json"
EMPTY_ESPHOME = b'{"devices": []}'
ESPHOME_FIELDS = {"mac", "host", "port", "allow_actions"}


def decode_esphome(content):
    """Return the declared ESPHome devices, each keyed by its WiFi MAC as HA's entry unique ID."""
    try:
        document = json.loads(content)
        if set(document) != {"devices"}:
            raise ValueError()
        macs = [device["mac"] for device in document["devices"]]
        if len(set(macs)) != len(macs):
            raise ValueError()
        for device in document["devices"]:
            port = device.get("port", 6053)
            if set(device) - ESPHOME_FIELDS or not valid_string(device["mac"], r"([0-9a-f]{2}:){5}[0-9a-f]{2}"):
                raise ValueError()
            if not isinstance(device.get("host", ""), str) or not isinstance(device.get("allow_actions", False), bool):
                raise ValueError()
            if type(port) is not int or not 0 < port < 65536:
                raise ValueError()
        return document
    except (ValueError, TypeError, KeyError, AttributeError) as error:
        raise InvalidData("Invalid ESPHome configuration.") from error


def validate_esphome(content):
    decode_esphome(content)


class Section(NamedTuple):
    document: str
    validate: Callable
    default: bytes | None = None
    asset_mime: str | None = None


SECTIONS = {
    "environment": Section("layout.json", validate_layout, asset_mime="image/"),
    POLICY_SECTION: Section(POLICY_FILE, validate_policy, default=EMPTY_POLICY),
    REGISTRY_SECTION: Section(REGISTRY_FILE, validate_registry, default=EMPTY_REGISTRY),
    HTTP_SECTION: Section(HTTP_FILE, validate_http, default=EMPTY_HTTP),
    ESPHOME_SECTION: Section(ESPHOME_FILE, validate_esphome, default=EMPTY_ESPHOME),
}


APPLIED_FILE = ".applied-desired.json"


def package_revision(files):
    digest = sha256()
    for name, content in files.items():
        digest.update(name.encode() + b"\0" + sha256(content).digest())
    return digest.hexdigest()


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
            if self.current_revision(section, filename) != expected:
                raise Conflict()
            self.check_document(section, content)
            self.ensure_directory(path.parent)
            self.atomic_write(path, content)
            return revision(content)

    def apply_desired(self, desired):
        """Apply each changed section of a deployed package; return a report per section."""
        report = {}
        try:
            path = self.root / APPLIED_FILE
            applied = json.loads(path.read_bytes()) if path.is_file() else {}
        except (OSError, ValueError) as error:
            applied = {}
            report[APPLIED_FILE] = f"failed: {error!r}"
        for section in SECTIONS:
            source = Path(desired) / section
            try:
                if not source.is_dir():
                    continue
                files = {path.name: path.read_bytes() for path in sorted(source.iterdir()) if path.is_file()}
                digest = package_revision(files)
                if applied.get(section) == digest:
                    report[section] = "unchanged"
                    continue
                self.apply_section(section, files)
            except (OSError, ValueError, Conflict) as error:
                report[section] = f"failed: {error!r}"
                continue
            applied[section] = digest
            report[section] = "applied"
        self.ensure_directory(self.root)
        self.atomic_write(self.root / APPLIED_FILE, json.dumps(applied, sort_keys=True).encode())
        return report

    def export_package(self):
        """Return the saved sections as a zip laid out like the desired directory."""
        buffer = BytesIO()
        with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as archive:
            for section in SECTIONS:
                folder = self.root / section
                if not folder.is_dir():
                    continue
                for path in sorted(folder.iterdir()):
                    try:
                        content, _, _ = self.read(section, path.name)
                    except FileNotFoundError:
                        continue
                    archive.writestr(f"{section}/{path.name}", content)
        return buffer.getvalue()

    def check_document(self, section, content, pending=()):
        """Validate a document and require its asset to be an allowed, stored or pending file."""
        definition = SECTIONS[section]
        asset = definition.validate(content)
        if asset is None:
            return
        try:
            allowed = asset != definition.document and (asset in pending or self.path(section, asset).is_file())
        except FileNotFoundError:
            allowed = False
        if not allowed:
            raise InvalidData("Document must reference an allowed asset.")

    def apply_section(self, section, files):
        document = SECTIONS[section].document
        assets = {self.path(section, name): content for name, content in files.items() if name != document}
        if document in files:
            self.check_document(section, files[document], files)
        for path, content in assets.items():
            self.ensure_directory(path.parent)
            self.atomic_write(path, content)
        if document in files:
            self.save(section, document, files[document], self.current_revision(section, document))

    def current_revision(self, section, filename):
        """Return the stored revision, or None when the document does not exist yet."""
        try:
            return self.read(section, filename)[1]
        except FileNotFoundError:
            return None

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
