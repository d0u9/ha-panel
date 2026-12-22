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
from threading import RLock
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


class Section(NamedTuple):
    document: str
    validate: Callable
    default: bytes | None = None
    asset_mime: str | None = None
    external_path: Path | None = None
    required_secrets: Callable | None = None
    project_actual: Callable | None = None
    normalize: Callable | None = None
    export_document: Callable | None = None


SECTIONS = {
    "environment": Section("layout.json", validate_layout, asset_mime="image/"),
    POLICY_SECTION: Section(POLICY_FILE, validate_policy, default=EMPTY_POLICY),
    REGISTRY_SECTION: Section(REGISTRY_FILE, validate_registry, default=EMPTY_REGISTRY),
    HTTP_SECTION: Section(HTTP_FILE, validate_http, default=EMPTY_HTTP),
}


APPLIED_FILE = ".applied-desired.json"


def package_revision(files):
    digest = sha256()
    for name, content in sorted(files.items()):
        digest.update(name.encode() + b"\0" + sha256(content).digest())
    return digest.hexdigest()


class PanelStore:
    def __init__(self, root, sections=None):
        """Sections a feature contributes (sections) join the store's own."""
        self.root = Path(root).absolute()
        self.sections = SECTIONS | (sections or {})
        self.lock = RLock()

    def path(self, section, filename):
        definition = self.sections.get(section)
        if definition is None or not valid_string(filename, r"[A-Za-z0-9_-][A-Za-z0-9._-]*\.[A-Za-z0-9]+"):
            raise FileNotFoundError(filename)
        mime = mimetypes.guess_type(filename)[0]
        if filename != definition.document and not (definition.asset_mime and mime and mime.startswith(definition.asset_mime)):
            raise FileNotFoundError(filename)
        path = definition.external_path if definition.external_path is not None else self.root / section / filename
        if path.resolve() != path:
            raise FileNotFoundError(filename)
        return path

    def read(self, section, filename):
        path = self.path(section, filename)
        definition = self.sections[section]
        if path.is_file():
            content = path.read_bytes()
        elif not path.exists() and filename == definition.document and definition.default is not None:
            content = definition.default
        else:
            raise FileNotFoundError(filename)
        mime = mimetypes.guess_type(path.name)[0]
        return content, revision(content), mime

    def save(self, section, filename, content, expected):
        definition = self.sections.get(section)
        if definition is None or filename != definition.document:
            raise FileNotFoundError(filename)
        return self.save_section(section, {filename: content}, expected)

    def save_section(self, section, files, expected, schedule=True):
        """Write a section's assets, then its document if given, when the document is still at expected.

        expected is None when the document must not exist yet. Saving the document removes the assets it no
        longer references. Return the document's new revision, or None when only assets were written.
        """
        definition = self.sections.get(section)
        if definition is None:
            raise FileNotFoundError(section)
        paths = {name: self.path(section, name) for name in files}
        document = files.get(definition.document)
        with self.lock:
            if document is not None:
                # A repeated save finds its own document stored: that is success, not a conflict.
                if not definition.external_path and self.current_revision(section, definition.document) not in (expected, revision(document)):
                    raise Conflict()
                referenced = self.check_document(section, document, files)
            for name, content in files.items():
                if name != definition.document:
                    self.ensure_directory(paths[name].parent)
                    self.atomic_write(paths[name], content)
            if document is None:
                return None
            self.ensure_directory(paths[definition.document].parent)
            if definition.external_path:
                if schedule:
                    raise InvalidData("Use the Home Assistant editor for this document.")
                self.write_native(section, document, expected)
            else:
                self.atomic_write(paths[definition.document], document)
            if definition.asset_mime:
                self.prune_assets(section, referenced)
            if schedule and definition.project_actual:
                self.schedule(section, files)
            return revision(document)

    def prune_assets(self, section, referenced):
        """Remove the section's files other than its document and the asset it references."""
        folder = self.root / section
        keep = {self.sections[section].document, referenced}
        removed = [path for path in folder.iterdir() if path.is_file() and path.name not in keep]
        for path in removed:
            path.unlink()
        if removed:
            self.sync_directory(folder)

    def section_files(self, section, projected=True):
        """Read the actual document and its referenced asset, if present."""
        definition = self.sections[section]
        path = self.path(section, definition.document)
        if not path.is_file() and (not projected or definition.project_actual is None):
            return {}
        content = self.read(section, definition.document)[0]
        if projected and definition.project_actual:
            content = definition.project_actual(content)
            if not path.is_file() and definition.normalize and content == definition.normalize(definition.default):
                return {}
        files = {definition.document: content}
        if definition.asset_mime:
            for asset in sorted(path.parent.iterdir()):
                if asset.name != definition.document and asset.is_file():
                    try:
                        files[asset.name] = self.read(section, asset.name)[0]
                    except FileNotFoundError:
                        continue
        return files

    def applied(self):
        path = self.root / APPLIED_FILE
        applied = json.loads(path.read_bytes()) if path.is_file() else {}
        if not isinstance(applied, dict):
            raise InvalidData("Invalid applied configuration record.")
        return applied

    def conflict_folder(self, section):
        if section not in self.sections:
            raise FileNotFoundError(section)
        return self.root / ".conflicts" / section

    def conflict_versions(self, section):
        return sorted(path.stem for path in self.conflict_folder(section).glob("*.zip"))

    def section_status(self, section, applied, files, desired=None, include_conflicts=True):
        """Compute configuration status from the last applied and actual revisions."""
        record = applied.get(section)
        actual = package_revision(files)
        baseline = record.get("actual") if isinstance(record, dict) else record
        if include_conflicts and self.conflict_versions(section):
            return "conflict"
        if desired is not None and actual == desired:
            return "consistent"
        if baseline is None:
            return "modified" if files else "consistent"
        if baseline == actual:
            return "consistent"
        if desired is not None and desired != (record.get("desired") if isinstance(record, dict) else record):
            return "conflict"
        return "modified"

    def effective_files(self, section, record):
        definition = self.sections[section]
        if definition.project_actual and isinstance(record, dict) and record.get("pending"):
            return self.normalized(section, self.section_files(section, projected=False))
        return self.section_files(section)

    def statuses(self):
        with self.lock:
            try:
                applied = self.applied()
            except (OSError, ValueError):
                applied = {}
            return {section: self.status(section, applied) for section in self.sections}

    def status(self, section, applied):
        conflicts = self.conflict_versions(section)
        try:
            files = self.effective_files(section, applied.get(section))
            return {"status": self.section_status(section, applied, files), "conflicts": conflicts}
        except (OSError, ValueError) as error:
            return {"status": "conflict" if conflicts else "modified", "conflicts": conflicts,
                    "error": self.section_error(error)}

    def preserve_conflict(self, section, files):
        folder = self.conflict_folder(section)
        self.ensure_directory(folder)
        path = folder / f"{package_revision(files)}.zip"
        if not path.exists():
            self.atomic_write(path, self.package({section: self.export_section(section, files)}))

    def export_conflict(self, section, version):
        with self.lock:
            return self.conflict_path(section, version).read_bytes()

    def resolve_conflict(self, section, version):
        """Remove a preserved version; one already gone is resolved."""
        with self.lock:
            path = self.conflict_path(section, version)
            if not path.exists():
                return
            path.unlink()
            self.sync_directory(path.parent)

    def conflict_path(self, section, version):
        if not valid_string(version, r"[a-f0-9]{64}"):
            raise FileNotFoundError(version)
        path = self.conflict_folder(section) / f"{version}.zip"
        if path.resolve() != path:
            raise FileNotFoundError(version)
        return path

    def apply_desired(self, desired):
        """Apply changed sections independently; preserve overwritten edits before writing."""
        report = {}
        with self.lock:
            try:
                applied = self.applied()
            except (OSError, ValueError) as error:
                applied = {}
                report[APPLIED_FILE] = f"failed: {error!r}"
            for section in self.sections:
                try:
                    result = self.apply_package_section(section, Path(desired) / section, applied)
                    if result:
                        report[section] = result
                except (OSError, ValueError, Conflict) as error:
                    report[section] = f"failed: {error!r}"
        return report

    def normalized(self, section, files):
        definition = self.sections[section]
        if definition.normalize and definition.document in files:
            return {definition.document: definition.normalize(files[definition.document])}
        return files

    def write_applied(self, applied):
        self.ensure_directory(self.root)
        self.atomic_write(self.root / APPLIED_FILE, json.dumps(applied, sort_keys=True).encode())

    def apply_package_section(self, section, source, applied):
        definition = self.sections[section]
        if not source.is_dir():
            return None
        files = {path.name: path.read_bytes() for path in sorted(source.iterdir()) if path.is_file()}
        digest = package_revision(files)
        record = applied.get(section)
        previous = record.get("desired") if isinstance(record, dict) else record
        if previous == digest:
            return "unchanged"
        document = definition.document
        if document not in files:
            raise InvalidData("Package has no document.")
        referenced = self.check_document(section, files[document], files)
        raw = self.section_files(section, projected=False)
        if definition.project_actual and isinstance(record, dict) and record.get("pending"):
            self.preserve_pending_edits(section, record)
        actual = self.effective_files(section, record) if definition.project_actual else raw
        target = self.normalized(section, {name: value for name, value in files.items() if name in (document, referenced)})
        status = self.section_status(section, applied, actual, package_revision(target), include_conflicts=False)
        if actual != target and status in ("modified", "conflict"):
            self.preserve_conflict(section, actual)
        previous_content = raw.get(document, definition.default)
        expected = revision(previous_content) if previous_content is not None else None
        observed = package_revision(self.section_files(section)) if definition.project_actual else None
        self.save_section(section, files, expected, schedule=False)
        applied[section] = {"desired": digest, "actual": package_revision(target),
                            "pending": package_revision(target) if definition.project_actual or definition.external_path else None,
                            "observed": observed}
        self.write_applied(applied)
        return "applied"

    def schedule(self, section, files):
        applied = self.applied()
        previous = applied.get(section)
        record = previous if isinstance(previous, dict) else {"desired": previous, "actual": previous}
        record["pending"] = package_revision(self.normalized(section, files))
        record["observed"] = package_revision(self.section_files(section))
        applied[section] = record
        self.write_applied(applied)

    def pending(self, section):
        with self.lock:
            record = self.applied().get(section)
            return record.get("pending") if isinstance(record, dict) else None

    def preserve_pending_edits(self, section, record):
        actual = self.section_files(section)
        digest = package_revision(actual)
        if record.get("observed") not in (None, digest) and record.get("pending") != digest:
            self.preserve_conflict(section, actual)
        record["observed"] = digest

    def prepare_pending(self, section):
        with self.lock:
            applied = self.applied()
            record = applied.get(section)
            if isinstance(record, dict) and record.get("pending") and self.sections[section].project_actual:
                self.preserve_pending_edits(section, record)
                self.write_applied(applied)
                return record["pending"]
            return None

    def complete(self, section, pending):
        with self.lock:
            applied = self.applied()
            record = applied.get(section)
            if pending and isinstance(record, dict) and record.get("pending") == pending:
                record["pending"] = None
                record.pop("observed", None)
                self.write_applied(applied)

    def export_package(self, section=None):
        if section is not None and section not in self.sections:
            raise FileNotFoundError(section)
        with self.lock:
            applied = self.applied()
            sections, errors = {}, {}
            for name in self.sections if section is None else (section,):
                try:
                    sections[name] = self.export_section(name, self.effective_files(name, applied.get(name)))
                except (OSError, ValueError) as error:
                    if section is not None:
                        raise
                    errors[name] = self.section_error(error)
            return self.package(sections, errors)

    @staticmethod
    def section_error(error):
        return str(error) if isinstance(error, InvalidData) else "Section could not be read."

    def write_native(self, section, content, expected):
        """Check the native editor's latest revision before replacing the file."""
        definition = self.sections[section]
        current = self.section_files(section, projected=False)
        document = current.get(definition.document)
        actual = revision(document) if document is not None else None
        if actual != expected and document != content:
            self.preserve_conflict(section, current)
        self.atomic_write(definition.external_path, content)

    def export_section(self, section, files):
        definition = self.sections[section]
        if definition.export_document and definition.document in files:
            files = files | {definition.document: definition.export_document(files[definition.document])}
        required = definition.required_secrets(files[definition.document]) if definition.required_secrets and definition.document in files else ()
        return files, required

    def package(self, sections, errors=None):
        buffer = BytesIO()
        required = set()
        with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as archive:
            for section, (files, secrets) in sections.items():
                for name, content in files.items():
                    archive.writestr(f"{section}/{name}", content)
                required.update(secrets)
            archive.writestr("secrets-required", "\n".join(sorted(required)))
            if errors:
                archive.writestr("export-errors.json", json.dumps(errors, sort_keys=True))
        return buffer.getvalue()

    def check_document(self, section, content, pending=()):
        """Validate a document, require its asset to be an allowed, stored or pending file, and return it."""
        definition = self.sections[section]
        asset = definition.validate(content)
        if asset is None:
            return None
        try:
            allowed = asset != definition.document and (asset in pending or self.path(section, asset).is_file())
        except FileNotFoundError:
            allowed = False
        if not allowed:
            raise InvalidData("Document must reference an allowed asset.")
        return asset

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
        """Replace the file durably; one that already holds the content is left alone."""
        if path.is_file() and path.read_bytes() == content:
            return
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
