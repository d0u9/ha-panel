"""The items of a change-driven section: what differs, and what waits to be applied."""

import json
from typing import Callable, NamedTuple

from .credentials import same_secret
from .store import error_text
from .wanted import REFUSED, WAITING


class Change(NamedTuple):
    """One item that differs between two documents; before is None for a new item and after for a removed one."""

    key: str
    before: dict | None
    after: dict | None
    # Whether the item's secrets are others than those last applied.
    secret: bool = False

    @property
    def item(self):
        """What is declared, or was before its removal; it may have no field at all."""
        return self.before if self.after is None else self.after

    @property
    def fields(self):
        """The fields to apply; those left out stay as the home has them."""
        before, after = self.before or {}, self.after or {}
        # A field declared to have no value differs from one that is not declared.
        return frozenset(name for name in before.keys() | after.keys() if name not in before or name not in after or before[name] != after[name])


class Pending(NamedTuple):
    """A change that is not applied yet: waiting, failed or refused, and why. It never holds a secret."""

    section: str
    key: str
    change: Change | None
    state: str = WAITING
    reason: str = ""
    # Whether the home is new or was reset: nothing in it was edited, so nothing it replaces is preserved.
    fresh: bool = False
    # The fields the home had after the first failed attempt; only what differs from them was edited since.
    left: dict | None = None
    # Whether this attempt leaves it alone, because what it replaces could not be preserved.
    held: bool = False


class Items(NamedTuple):
    """What a change-driven section says about its items; only pure functions."""

    # decode(content) returns {key: {field: value}}, or None when nothing is declared; what refers to another comes after it.
    decode: Callable
    # encode(items) returns the document of such items; a field without a value is left out.
    encode: Callable
    # changes(before, after) returns the Change of every item that differs between two such documents.
    changes: Callable
    # wanted(change, secrets), with {name: secret}, returns what to ask of the home, the object to remove from it, or None for what only the panel uses.
    wanted: Callable
    # fields(object) returns the {field: value} of an object the home has.
    fields: Callable
    kinds: tuple
    # secrets(key, item) returns {name: whether the item cannot do without it}, in a section that has secrets.
    secrets: Callable | None = None
    # check_export(object) raises InvalidData when the home has something an export would lose.
    check_export: Callable | None = None
    # concern(declared, object) returns what to say of an applied item an administrator should look at, as {placeholder: text}, or None.
    concern: Callable | None = None
    # The kinds of object whose change can begin or end a concern.
    concerned: tuple = ()
    # The kind of issue that says it.
    concern_kind: str = "concern"
    # title(key) names an item, or a subject, for a person; without it the key does.
    title: Callable = str
    # left_out(object) returns the names of what the home has for it that an export does not have; such an object has a title.
    left_out: Callable | None = None
    # generated(key) says whether the home makes up the item's first value, so that replacing it displaces no edit.
    generated: Callable | None = None
    # made_up(field, value) says whether the home takes this value by itself; while nothing declares the field,
    # replacing it displaces no edit, and an export names it as left out: declared, it would stay for good.
    made_up: Callable | None = None
    # unique(key) returns the field whose value no two items may share, or None.
    unique: Callable | None = None
    # references(key, item) returns the (section, key) of the items an item refers to, which an export must have too.
    references: Callable | None = None
    # subject(key) names what in the home the item is about, in a section where that can be absent and several items can share it.
    subject: Callable | None = None
    # absent(object) says whether the home does not have what it looked for.
    absent: Callable | None = None
    # belonging(object) returns the (keys, item) of this section that an object is, which belongs to what another item
    # declares; the object may be declared by any of the keys, and the first is for one that is not.
    belonging: Callable | None = None
    # The kinds an export has every object of, though nobody declared it; belonging tells the item of each.
    whole: tuple = ()
    # sets(key) returns the fields of an item whose value is a set: each element is added or removed on its own.
    sets: Callable = lambda _key: ()
    # Whether applying one restarts the home; such items come after all others.
    restarts: bool = False
    # For a section kept only in a file of the home's own, whose other entries are not the panel's:
    # entries(content) returns the items of that file.
    entries: Callable | None = None
    # unnamed(content) names the entries of that file that are no items, which an export leaves out.
    unnamed: Callable | None = None
    # written(content) returns the items of a declared document word for word, where decode brings what means the same into one form.
    written: Callable | None = None
    # edit(content, change) returns the file's content with one change made, and whether that loses comments.
    edit: Callable | None = None

    def by_itself(self, declared, fields):
        """Return the names of the fields the home made up and nobody declared."""
        return {field for field, value in fields.items() if self.made_up and field not in declared and self.made_up(field, value)}

    def needed(self, content):
        """Name the secrets a document cannot do without."""
        declared = (self.decode(content) or {}) if self.secrets else {}
        return [name for key, item in declared.items() for name, needed in self.secrets(key, item).items() if needed]


def alike(name):
    """Home Assistant takes names that differ only in case or spaces for the same."""
    return name.casefold().replace(" ", "")


def item_secrets(items, key, item, secrets):
    """Return {name: secret} of the item's secrets that are there, and whether one it needs is not."""
    names = items.secrets(key, item) if items.secrets else {}
    found = {name: secret for name in names if (secret := secrets(name))}
    return found, any(needed and name not in found for name, needed in names.items())


def as_secret(found):
    """Several secrets as one text, to be hashed and compared."""
    return json.dumps(found, sort_keys=True) if found else ""


def item_changes(before, after):
    """Compare two {key: {field: value}} documents; removals come last, what refers to another before it."""
    changed = [Change(key, before.get(key), item) for key, item in after.items() if before.get(key) != item]
    return changed + [Change(key, item, None) for key, item in reversed(before.items()) if key not in after]


def outstanding(store, section, secrets):
    """Return the Pending items of a section: what is stored minus what the record says was applied."""
    definition = store.sections[section]
    items = definition.items
    try:
        applied, hashes = store.recorded_items(section)
        # The home's own file has what the home has; what is declared for it is only in the merged contract.
        stored = store.recorded_contract(section) if definition.external_path else items.decode(store.read(section, definition.document)[0])
        if stored is None:
            return []
        changes = {change.key: change for change in items.changes(applied, stored)}
        for key, item in stored.items():
            found, lacking = item_secrets(items, key, item, secrets)
            if lacking or found and not same_secret(as_secret(found), hashes.get(key)):
                changes[key] = Change(key, applied.get(key), item, secret=True)
    except (OSError, ValueError) as error:
        return [Pending(section, "", None, REFUSED, error_text(error))]
    return [Pending(section, key, change) for key, change in changes.items()]
