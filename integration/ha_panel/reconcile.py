"""Startup: merge a changed contract into the stored sections and hand what is not applied yet to runtime."""

from functools import partial

from .contract import credentials_file, desired_folder
from .credentials import read_secret
from .items import Pending, outstanding
from .store import OLD_FORMAT, REPLACED, InvalidData, PanelStore, error_text
from .wanted import EXISTING, REFUSED


def reconcile(contract, store, owner):
    """Return the Pending items of every change-driven section; writes nothing to the home."""
    try:
        if owner != EXISTING:
            # The home is new or was reset: nothing applied before is there any more.
            store.forget_items()
    except (OSError, ValueError) as error:
        return [Pending(section, "", None, REFUSED, error_text(error)) for section in change_driven(store)]
    secrets = partial(read_secret, credentials_file(contract) if contract else None)
    pending = []
    for section in change_driven(store):
        try:
            if contract:
                merge_section(PanelStore(desired_folder(contract), store.sections), store, section)
        except (OSError, ValueError) as error:
            # The section stays as last applied; what was pending before still is.
            pending.append(Pending(section, "", None, REFUSED, error_text(error)))
        pending += outstanding(store, section, secrets)
    # The home's own files outlive its reset, and may hold edits.
    return [item._replace(fresh=owner != EXISTING and not store.sections[item.section].external_path) for item in pending]


def change_driven(store):
    return [section for section, definition in store.sections.items() if definition.items]


def merge_section(packages, store, section):
    """Bring what the contract changed since it was last merged into the stored section."""
    folder = packages.root / section
    if not folder.is_dir():
        return
    definition = store.sections[section]
    files = packages.package_files(folder)
    packages.check_package(section, files)
    declared = definition.items.decode(files[definition.document])
    base = store.recorded_contract(section)
    if declared == base:
        return
    if definition.external_path:
        # Nothing of it is stored in the panel; runtime changes the entries in the home's file.
        store.record_contract(section, declared)
        return
    before = store.section_files(section)
    stored = readable(definition, before)
    merged, displaced = merge(definition.items.changes(base or {}, declared), stored or {})
    if displaced or (stored is None and before):
        store.preserve_conflict(section, before, REPLACED if displaced else OLD_FORMAT)
    # The contract's own text where nothing else is stored, so its revision is the contract's.
    content = files[definition.document] if merged == declared else definition.items.encode(merged)
    store.save_section(section, {definition.document: content}, store.current_revision(section, definition.document))
    store.record_contract(section, declared)


def readable(definition, files):
    """Return the stored items, or None when there are none or they are in an older format."""
    try:
        return definition.items.decode(files[definition.document]) if files else None
    except InvalidData:
        return None


def merge(changes, stored):
    """Apply the contract's changes to the stored items, field by field.

    Return the result and whether it displaced a value that was edited in the panel.
    """
    merged, displaced = dict(stored), False
    for change in changes:
        current = merged.get(change.key)
        if current is not None:
            displaced |= any(current.get(field) not in ((change.before or {}).get(field), (change.after or {}).get(field)) for field in change.fields)
        if change.after is None:
            merged.pop(change.key, None)
            continue
        kept = {name: value for name, value in (current or change.after).items() if name not in change.fields}
        merged[change.key] = kept | {name: value for name, value in change.after.items() if name in change.fields}
    return merged, displaced
