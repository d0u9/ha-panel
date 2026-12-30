"""Merge what changed in a home into the contract: python3 -m ha_panel.import_export <export.zip> <contract folder> <result.json>.

An export holds the contract its home merged last. What differs between that and the home was changed there, and is
brought onto the present contract by the rule that also deploys. It needs no Home Assistant and nothing but Python.
"""

import argparse
from datetime import datetime
import json
from pathlib import Path
import re
import zipfile

from .contract import DEFINITIONS, desired_folder
from .merge import merge
from .store import ERRORS_FILE, EXPORT_FILE, LEFT_OUT_FILE, InvalidData, PanelStore, error_text

# Found at every position: states.sensor.example names sensor.example.
ENTITY_ID = re.compile(r"(?<![a-z0-9_])(?=([a-z0-9_]+\.[a-z0-9_]+)(?![a-z0-9_]))")


def read_export(path):
    """Return what the export says of itself and {section: {file name: content}}."""
    try:
        with zipfile.ZipFile(path) as archive:
            files = {name: archive.read(name) for name in archive.namelist()}
        about = json.loads(files[EXPORT_FILE])
        datetime.fromisoformat(about["exportedAt"])
        if not isinstance(about["base"], dict | None):
            raise ValueError()
    except (KeyError, ValueError, TypeError, zipfile.BadZipFile) as error:
        raise InvalidData("This is no full export of ha_panel, or one of another format.") from error
    if about["base"] is None:
        raise InvalidData(f"The home could not read what was last deployed to it, so its changes cannot be told: {about.get('error')}")
    sections = {}
    for name, content in files.items():
        section, slash, filename = name.partition("/")
        if slash:
            sections.setdefault(section, {})[filename] = content
    return about | {"errors": json.loads(files.get(ERRORS_FILE, b"{}")), "notExported": json.loads(files.get(LEFT_OUT_FILE, b"{}"))}, sections


def check_known(sections):
    if unknown := sorted(sections - DEFINITIONS.keys()):
        raise InvalidData(f"Unknown section: {', '.join(unknown)}.")


class Merged:
    """One section after the merge: its items, or for one without items its files as one item."""

    def __init__(self, section, base, home, contract):
        self.section, self.definition = section, DEFINITIONS[section]
        self.home, self.items = home, self.definition.items
        self.contract = self.read(contract)
        before = self.read_base(base)
        # An export without the document of a section, as of one the home could not read, says nothing about it.
        after = self.read(home) if self.definition.document in home else before
        sets = self.items.sets if self.items else lambda _name: ()
        self.merged, self.clashes = merge(before, after, self.contract, False, sets)
        self.new = self.merged.keys() - self.contract.keys()

    def read_base(self, base):
        """A home nothing was deployed to has none; of a section without items it is the revision of its files."""
        if base is None:
            return {}
        return self.read({self.definition.document: json.dumps(base).encode()}) if self.items else self.as_item(base)

    def as_item(self, revision):
        return {self.section: {"files": revision}}

    def read(self, files):
        if self.definition.document not in files:
            return {}
        store = PanelStore(Path(), DEFINITIONS)
        if self.items:
            return (self.items.written or self.items.decode)(files[self.definition.document]) or {}
        referenced = store.check_package(self.section, files)
        return self.as_item(store.content_revision(self.section, {name: content for name, content in files.items() if name in (self.definition.document, referenced)}))

    def drop_unused(self, used):
        """Leave out the values the home made up, such as the ID of every entity, that nothing refers to; return them."""
        if not self.items or not self.items.generated:
            return []
        made_up = {key: self.merged[key][self.items.unique(key)] for key in self.new if self.items.generated(key)}
        unused = {key: value for key, value in made_up.items() if value not in used}
        self.merged = {key: item for key, item in self.merged.items() if key not in unused}
        return sorted(unused.values())

    def texts(self):
        """Everything that may refer to an entity, but the IDs themselves."""
        if not self.items:
            return [content.decode(errors="replace") for content in self.home.values()]
        return [json.dumps(item, ensure_ascii=False) for key, item in self.merged.items() if not (self.items.generated and self.items.generated(key))]

    def document(self, items):
        return json.loads(self.items.encode(items))

    def title(self, key):
        return self.items.title(key) if self.items else key

    def changes(self):
        """Say what the contract gets, one item each."""
        for key in dict.fromkeys((*self.contract, *self.merged)):
            before, after = self.contract.get(key), self.merged.get(key)
            fields = sorted(field for field in {**(before or {}), **(after or {})} if (before or {}).get(field) != (after or {}).get(field))
            if (before is None) != (after is None) or fields:
                yield {"section": self.section, "item": self.title(key), "change": "added" if before is None else "removed" if after is None else "changed", "fields": fields}

    def asked(self):
        """Say what both sides changed; the contract stays as it is there."""
        return [{"section": self.section, "item": self.title(key), "field": field, "home": home, "contract": contract} for key, field, home, contract in self.clashes]


def merge_export(export, contract, texts=(), after=None):
    """Return the result for the person who imports; the contract is a folder and only read."""
    about, home = read_export(export)
    if after and datetime.fromisoformat(about["exportedAt"]).astimezone() < after.astimezone():
        raise InvalidData("A later export was imported already; this one would undo what changed since.")
    folder = desired_folder(contract)
    present = {path.name: PanelStore.package_files(path) for path in folder.iterdir() if path.is_dir()}
    check_known(home.keys() | present.keys() | about["base"].keys())
    sections = []
    for name in DEFINITIONS:
        try:
            sections.append(Merged(name, about["base"].get(name), home.get(name, {}), present.get(name, {})))
        except InvalidData as error:
            raise InvalidData(f"{name}: {error}") from error
    used = {found for text in (*texts, *(text for section in sections for text in section.texts())) for found in ENTITY_ID.findall(text)}
    unused = [value for section in sections for value in section.drop_unused(used)]
    changes = [change for section in sections for change in section.changes()]
    changed = [section for section in sections if any(change["section"] == section.section for change in changes)]
    return {
        "exportedAt": about["exportedAt"],
        "changes": changes,
        "clashes": [clash for section in sections for clash in section.asked()],
        # The whole new document of each changed section; of one without items, the files to take from the export.
        "documents": {section.section: section.document(section.merged) for section in changed if section.items},
        # The same as the contract has them now, laid out alike: what differs between the two is all there is to write.
        "present": {section.section: section.document(section.contract) for section in changed if section.items},
        "files": {section.section: sorted(section.home) for section in changed if not section.items},
        "unusedEntityIds": unused,
        "unreadable": about["errors"],
        "notExported": about["notExported"],
    }


def main(arguments=None):
    """Write the result and exit with 0, also when it has clashes; exit with 1 and the reason when there is none."""
    parser = argparse.ArgumentParser(description="Merge what changed in a home into the contract of the configuration repository.")
    parser.add_argument("export", type=Path, help="the ZIP the panel exported")
    parser.add_argument("contract", type=Path, help="the folder that holds desired/, as it is now")
    parser.add_argument("result", type=Path, help="the JSON file to write")
    parser.add_argument("--after", type=datetime.fromisoformat, help="the exportedAt of the last export that was imported; an older one is refused")
    parser.add_argument("--mentions", type=Path, action="append", default=[], help="another file that may refer to entities by their ID")
    options = parser.parse_args(arguments)
    try:
        result = merge_export(options.export, options.contract, [path.read_text() for path in options.mentions], options.after)
        PanelStore.atomic_write(options.result, json.dumps(result, ensure_ascii=False, indent=2).encode() + b"\n")
    except (OSError, ValueError) as error:
        raise SystemExit(error_text(error)) from error


if __name__ == "__main__":
    main()
