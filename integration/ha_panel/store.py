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
from threading import RLock
from typing import NamedTuple, Callable


class Conflict(Exception):
    """The file has changed since the caller read it."""


class InvalidData(ValueError):
    """The document does not meet its declared contract."""


def error_text(error):
    """What to show of an error; a system error names its cause, not the path."""
    if isinstance(error, InvalidData):
        return str(error)
    return f"The files could not be used: {getattr(error, 'strerror', None) or type(error).__name__}."


def revision(content):
    return '"' + sha256(content).hexdigest() + '"'


FILE_NAME = r"[A-Za-z0-9_-][A-Za-z0-9._-]*\.[A-Za-z0-9]+"


def valid_string(value, pattern):
    return isinstance(value, str) and re.fullmatch(pattern, value) is not None


class Section(NamedTuple):
    document: str
    validate: Callable
    default: bytes | None = None
    # Whether every signed-in user may read it; otherwise only administrators may.
    public: bool = False
    asset_mime: str | None = None
    # The home's own file, for a section that is kept nowhere else.
    external_path: Path | None = None
    # Whether a contract without it is incomplete.
    required: bool = False
    # Whether it only eases work in this installation: no contract declares it, and neither an export nor the status has it.
    local: bool = False
    # How its items are compared and applied, for a section applied change by change.
    items: object | None = None


def declarable(sections):
    """Return those of the sections that a contract may declare."""
    return {name: section for name, section in sections.items() if not section.local}


APPLIED_FILE = ".applied-desired.json"
# Its existence tells the configuration repository that the installation is not new.
RECORD_FILE = ".applied.json"


# Beside the section's folder in the zip of a kept copy: why it was kept.
ABOUT_FILE = "about.json"
# In a full export, beside the folders of the sections: when it was made and what was last deployed to the home; the sections it lacks, and why; what of the others it lacks.
EXPORT_FILE = "export.json"
ERRORS_FILE = "export-errors.json"
LEFT_OUT_FILE = "not-exported.json"
REPLACED = "The deployed configuration replaced settings that were changed in the panel."
OLD_FORMAT = "The deployed configuration replaced a stored one in an older format."
EDITED = "The declared configuration replaced settings that were changed in Home Assistant."
COMMENTS = "A change to the file removed the comments in it."
UNKNOWN = "It was replaced; why was not recorded."


class SectionResult(NamedTuple):
    """What applying a section's package did: applied, unchanged or failed, then with the error."""

    state: str
    error: str = ""

    @classmethod
    def failure(cls, error):
        return cls("failed", error_text(error))

    @property
    def failed(self):
        return self.state == "failed"


def package_revision(files):
    digest = sha256()
    for name, content in sorted(files.items()):
        digest.update(name.encode() + b"\0" + sha256(content).digest())
    return digest.hexdigest()


def valid_record(record):
    return (
        isinstance(record, dict) and record.keys() <= {"release", "sections"}
        and isinstance(record.get("release", ""), str) and isinstance(record.get("sections"), dict)
        and all(isinstance(entry, dict) and entry.keys() <= {"contract", "items", "secrets"}
                and all(isinstance(value, dict) for value in entry.values()) for entry in record["sections"].values())
    )


class PanelStore:
    def __init__(self, root, sections):
        """Each feature declares its own section; the store knows only the mechanism."""
        self.root = Path(root).absolute()
        self.sections = sections
        self.lock = RLock()
        self.record = None

    def portable(self):
        """The sections a contract may declare and an export has."""
        return declarable(self.sections)

    def path(self, section, filename):
        definition = self.sections.get(section)
        if definition is None or not valid_string(filename, FILE_NAME):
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
        if definition.external_path:
            content = definition.items.encode(self.entries(section))
        elif path.is_file():
            content = path.read_bytes()
        elif not path.exists() and filename == definition.document and definition.default is not None:
            content = definition.default
        else:
            raise FileNotFoundError(filename)
        mime = mimetypes.guess_type(filename)[0]
        return content, revision(content), mime

    def save(self, section, filename, content, expected):
        definition = self.sections.get(section)
        if definition is None or filename != definition.document:
            raise FileNotFoundError(filename)
        return self.save_section(section, {filename: content}, expected)

    def save_section(self, section, files, expected):
        """Write a section's assets, then its document if given, when the document is still at expected.

        expected is None when the document must not exist yet. Saving the document removes the assets it no
        longer references. Return the document's new revision, or None when only assets were written.
        """
        definition = self.sections.get(section)
        if definition is None:
            raise FileNotFoundError(section)
        if definition.external_path:
            raise InvalidData("Use the Home Assistant editor for this document.")
        paths = {name: self.path(section, name) for name in files}
        document = files.get(definition.document)
        with self.lock:
            if document is not None:
                # A repeated save finds its own document stored: that is success, not a conflict.
                if self.current_revision(section, definition.document) not in (expected, revision(document)):
                    raise Conflict()
                referenced = self.check_document(section, document, files)
            for name, content in files.items():
                if name != definition.document:
                    self.ensure_directory(paths[name].parent)
                    self.atomic_write(paths[name], content)
            if document is None:
                return None
            self.ensure_directory(paths[definition.document].parent)
            self.atomic_write(paths[definition.document], document)
            if definition.asset_mime:
                self.prune_assets(section, referenced)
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

    def section_files(self, section):
        """Read the actual document and its referenced asset, if present."""
        definition = self.sections[section]
        path = self.path(section, definition.document)
        if not path.is_file():
            return {}
        content = self.read(section, definition.document)[0]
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
        try:
            applied = json.loads(path.read_bytes()) if path.is_file() else {}
        except ValueError as error:
            raise InvalidData("Invalid applied configuration record.") from error
        if not isinstance(applied, dict):
            raise InvalidData("Invalid applied configuration record.")
        return applied

    @staticmethod
    def applied_record(applied, section):
        """The section's record, or None before anything was applied; one in an older format is refused."""
        record = applied.get(section)
        if record is not None and not isinstance(record, dict):
            raise InvalidData("The applied configuration record has an unsupported format.")
        return record

    def conflict_folder(self, section):
        if section not in self.sections:
            raise FileNotFoundError(section)
        return self.root / ".conflicts" / section

    def conflict_versions(self, section):
        return sorted(path.stem for path in self.conflict_folder(section).glob("*.zip"))

    def content_revision(self, section, files):
        """Identify what the files say: the panel and the configuration repository lay a document out differently."""
        document = self.sections[section].document
        try:
            said = {document: json.dumps(json.loads(files[document]), sort_keys=True).encode()}
        except (KeyError, ValueError):
            said = {}
        return package_revision(files | said)

    def is_edited(self, section, applied, files):
        """Whether the files say something else than what was last applied."""
        record = self.applied_record(applied, section)
        return bool(files) if record is None else record["actual"] != self.content_revision(section, files)

    def statuses(self):
        with self.lock:
            try:
                applied, unreadable = self.applied(), {}
            except (OSError, ValueError):
                applied, unreadable = {}, {"error": "The applied configuration record could not be read."}
            return {section: unreadable | self.status(section, applied) for section in self.portable()}

    def status(self, section, applied):
        conflicts = self.conflict_versions(section)
        try:
            files = self.section_files(section)
            if self.sections[section].items:
                return {"status": self.items_status(section, files, conflicts), "conflicts": conflicts}
            return {"status": "conflict" if conflicts else "modified" if self.is_edited(section, applied, files) else "consistent", "conflicts": conflicts}
        except (OSError, ValueError) as error:
            return {"status": "conflict" if conflicts else "modified", "conflicts": conflicts,
                    "error": error_text(error)}

    def items_status(self, section, files, conflicts):
        """Compare the stored items with the contract last merged."""
        definition = self.sections[section]
        stored = definition.items.decode(files.get(definition.document, definition.default))
        # Nothing stored and nothing declared is the same, whether or not there is a document.
        return "conflict" if conflicts else "consistent" if (stored or {}) == (self.recorded_contract(section) or {}) else "modified"

    def is_empty(self, section, files):
        """Whether these files hold nothing an administrator wrote, such as a new installation's empty YAML."""
        definition = self.sections[section]
        default = definition.default or b""
        return files.keys() <= {definition.document} and files.get(definition.document, default).strip() in (b"", default.strip())

    def preserve_conflict(self, section, files, reason):
        """Keep a copy of what is about to be replaced, and why."""
        if self.is_empty(section, files):
            return
        folder = self.conflict_folder(section)
        self.ensure_directory(folder)
        path = folder / f"{package_revision(files)}.zip"
        if not path.exists():
            try:
                exported = self.export_section(section, files)
            except InvalidData:
                # A part of a section, or one in an older format, is kept as it is.
                exported = files, ()
            self.atomic_write(path, self.package({section: exported}, about={"reason": reason}))

    def kept(self, section, version):
        """Return when a copy was kept, in seconds since the epoch, why, and its files; one that cannot be read has no files."""
        with self.lock:
            path = self.conflict_path(section, version)
            kept_at = path.stat().st_mtime
            try:
                with zipfile.ZipFile(path) as archive:
                    names = archive.namelist()
                    files = {name.partition("/")[2]: archive.read(name) for name in names if name.startswith(f"{section}/")}
                    reason = json.loads(archive.read(ABOUT_FILE))["reason"] if ABOUT_FILE in names else UNKNOWN
            except Exception:
                # What a damaged zip raises depends on the byte that is wrong. Only this copy cannot be shown; the panel starts all the same.
                return kept_at, "The copy cannot be read.", None
            return kept_at, reason, files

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
                report[APPLIED_FILE] = SectionResult.failure(error)
            for section in (name for name, definition in self.sections.items() if not definition.items and not definition.local):
                try:
                    result = self.apply_package_section(section, Path(desired) / section, applied)
                    if result:
                        report[section] = result
                except (OSError, ValueError, Conflict) as error:
                    report[section] = SectionResult.failure(error)
        return report

    def create_record(self):
        """Write the record for the first time; from then on every change is written."""
        with self.lock:
            if not self.has_record():
                record = self.recorded()
                self.ensure_directory(self.root)
                self.write_record(record)

    def has_record(self):
        return (self.root / RECORD_FILE).exists()

    def recorded(self):
        """The record: the release last accepted and, per section, the contract last merged, the applied items and the hashes of their secrets.

        Until create_record it is only in memory: the file says that the installation is not new.
        """
        path = self.root / RECORD_FILE
        if self.record is None:
            try:
                record = json.loads(path.read_bytes()) if path.exists() else {"sections": {}}
            except ValueError as error:
                raise InvalidData("The record of applied items is not readable.") from error
            if not valid_record(record) or not record["sections"].keys() <= self.sections.keys():
                # A section that is not known comes from an older format, whose items must not be mixed with the present ones.
                raise InvalidData("The record of applied items has an unsupported format.")
            self.record = record
        return self.record

    def write_record(self, record):
        self.atomic_write(self.root / RECORD_FILE, json.dumps(record, sort_keys=True).encode())

    def change_record(self, **fields):
        changed = self.recorded() | fields
        if self.has_record():
            self.write_record(changed)
        self.record = changed

    def change_section(self, section, **fields):
        sections = self.recorded()["sections"]
        self.change_record(sections=sections | {section: sections.get(section, {}) | fields})

    def accepted_release(self):
        """Return the release series last accepted, or None."""
        with self.lock:
            return self.recorded().get("release")

    def accept_release(self, series):
        with self.lock:
            self.change_record(release=series)

    def written_contract(self, section):
        """Return the items of the contract last merged as they were written, or None."""
        with self.lock:
            return self.recorded()["sections"].get(section, {}).get("contract")

    def recorded_contract(self, section):
        """Return them in the form items are compared in."""
        written, items = self.written_contract(section), self.sections[section].items
        return items.decode(items.encode(written)) if written is not None and items.written else written

    def as_written(self, section, found):
        """Return the found items with the contract's own words for those that mean the same."""
        try:
            written, same = self.written_contract(section) or {}, self.recorded_contract(section) or {}
        except (OSError, ValueError):
            # Without a readable record there are no such words; the export says that it has no base.
            return found
        return {key: written[key] if item == same.get(key) else item for key, item in found.items()}

    def export_info(self, made_at):
        """Return what a full export says of itself: when it was made, and the base its changes are told from, or None and why."""
        try:
            with self.lock:
                applied = self.applied()
                base = {}
                for name, definition in self.portable().items():
                    if not definition.items:
                        if record := self.applied_record(applied, name):
                            base[name] = record["actual"]
                    elif (written := self.written_contract(name)) is not None:
                        base[name] = json.loads(definition.items.encode(written))
        except (OSError, ValueError) as error:
            return {"exportedAt": made_at, "base": None, "error": error_text(error)}
        return {"exportedAt": made_at, "base": base}

    def record_contract(self, section, document):
        with self.lock:
            self.change_section(section, contract=document)

    def recorded_items(self, section):
        """Return the applied items and the hashes of their secrets, each by the item's key."""
        with self.lock:
            entry = self.recorded()["sections"].get(section, {})
            return entry.get("items", {}), entry.get("secrets", {})

    def record_item(self, section, key, item, secret=None):
        """Record one item as applied, or as removed when item is None; secret is the hash of a newly applied one."""
        with self.lock:
            items, secrets = self.recorded_items(section)
            kept = {name: value for name, value in items.items() if name != key}
            hashes = {name: value for name, value in secrets.items() if name != key or item is not None}
            self.change_section(section, items=kept | ({} if item is None else {key: item}), secrets=hashes | ({key: secret} if secret else {}))

    def forget_items(self):
        """Nothing is applied any more; what was merged from the contract still is."""
        with self.lock:
            for section in self.recorded()["sections"]:
                self.change_section(section, items={}, secrets={})

    def write_applied(self, applied):
        self.ensure_directory(self.root)
        self.atomic_write(self.root / APPLIED_FILE, json.dumps(applied, sort_keys=True).encode())

    @staticmethod
    def package_files(source):
        return {path.name: path.read_bytes() for path in sorted(source.iterdir()) if path.is_file()}

    def check_package(self, section, files):
        """Validate a section's package and return the asset its document references."""
        document = self.sections[section].document
        if document not in files:
            raise InvalidData("Package has no document.")
        return self.check_document(section, files[document], files)

    def apply_package_section(self, section, source, applied):
        definition = self.sections[section]
        if not source.is_dir():
            return None
        files = self.package_files(source)
        digest = package_revision(files)
        record = self.applied_record(applied, section)
        if record and record["desired"] == digest:
            return SectionResult("unchanged")
        document = definition.document
        referenced = self.check_package(section, files)
        actual = self.section_files(section)
        target = {name: value for name, value in files.items() if name in (document, referenced)}
        content = self.content_revision(section, target)
        if self.is_edited(section, applied, actual) and self.content_revision(section, actual) != content:
            self.preserve_conflict(section, actual, REPLACED)
        previous_content = actual.get(document, definition.default)
        expected = revision(previous_content) if previous_content is not None else None
        self.save_section(section, files, expected)
        applied[section] = {"desired": digest, "actual": content}
        self.write_applied(applied)
        return SectionResult("applied")

    def entries(self, section):
        """Return the items in the home's own file of this section."""
        return self.sections[section].items.entries(self.external_file(section))

    def unnamed(self, section):
        """Name what the home's own file of this section has that is no item."""
        return self.sections[section].items.unnamed(self.external_file(section))

    def external_file(self, section):
        path = self.path(section, self.sections[section].document)
        return path.read_bytes() if path.is_file() else b""

    def edit_entry(self, section, change, seen):
        """Make one change in the home's own file; return whether the file changed.

        seen is the item the caller found there, or None. One edited since then is not replaced: nothing kept that edit.
        """
        definition = self.sections[section]
        with self.lock:
            content = self.external_file(section)
            if definition.items.entries(content).get(change.key) != seen:
                raise InvalidData("The entry was edited just now.")
            changed, loses_comments = definition.items.edit(content, change)
            if changed == content:
                return False
            if loses_comments:
                self.preserve_conflict(section, {definition.external_path.name: content}, COMMENTS)
            self.atomic_write(self.path(section, definition.document), changed)
            return True

    def export_package(self, section=None, actual=None, left_out=None, info=None):
        """Pack one section or all; actual gives the documents of sections whose values the home has, left_out what an export cannot have, info what export_info says."""
        if section is not None and section not in self.portable():
            raise FileNotFoundError(section)
        with self.lock:
            sections, errors = {}, {}
            for name in self.portable() if section is None else (section,):
                try:
                    files = self.section_files(name)
                    # What others refer to may be all of a section that has no file yet.
                    if actual and name in actual:
                        if isinstance(actual[name], Exception):
                            raise actual[name]
                        files = files | {self.sections[name].document: actual[name]}
                    sections[name] = self.export_section(name, files)
                except (OSError, ValueError) as error:
                    if section is not None:
                        raise
                    errors[name] = error_text(error)
            return self.package(sections, errors, {name: found for name, found in (left_out or {}).items() if name in sections}, info=info)

    def export_section(self, section, files):
        definition = self.sections[section]
        required = definition.items.needed(files[definition.document]) if definition.items and definition.document in files else ()
        return files, required

    def package(self, sections, errors=None, left_out=None, about=None, info=None):
        buffer = BytesIO()
        required = set()
        with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as archive:
            for section, (files, secrets) in sections.items():
                for name, content in files.items():
                    archive.writestr(f"{section}/{name}", content)
                required.update(secrets)
            archive.writestr("secrets-required", "\n".join(sorted(required)))
            for name, content in ((ERRORS_FILE, errors), (LEFT_OUT_FILE, left_out), (ABOUT_FILE, about), (EXPORT_FILE, info)):
                if content:
                    archive.writestr(name, json.dumps(content, sort_keys=True))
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
        # On a new installation nothing has created the panel's own folder yet either.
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
        """Replace the file durably and keep its mode; one that already holds the content is left alone."""
        if path.is_file() and path.read_bytes() == content:
            return
        fd, temporary = tempfile.mkstemp(dir=path.parent)
        try:
            with os.fdopen(fd, "wb") as stream:
                stream.write(content)
                if path.is_file():
                    # The home's own files stay readable for whom they were.
                    os.fchmod(stream.fileno(), path.stat().st_mode & 0o777)
                stream.flush()
                os.fsync(stream.fileno())
            os.replace(temporary, path)
            PanelStore.sync_directory(path.parent)
        finally:
            if os.path.exists(temporary):
                os.unlink(temporary)
