"""Show administrators the sections that cannot be read, and the copies kept of what was replaced."""

import asyncio
import json

from .store import InvalidData, error_text

LONGEST_VALUE = 100


async def compared(store, actual):
    """Return described() against what the home has: what is stored lacks values that nobody declared.

    await actual(section) returns {section: document or error} of a section whose values the home has.
    """
    present = {}
    for section, state in (await asyncio.to_thread(store.statuses)).items():
        if state["conflicts"]:
            present |= await actual(section)
    return await asyncio.to_thread(described, store, present)


def described(store, present=None):
    """Return the store's status of each section, with every kept copy as an administrator can judge it.

    present has the documents, or errors, to compare with in place of the stored ones.
    """
    return {section: state | {"conflicts": [copy for version in state["conflicts"] if (copy := describe(store, section, version, (present or {}).get(section)))]}
            for section, state in store.statuses().items()}


def describe(store, section, version, present):
    """Return when and why a copy was kept and what it has that is different now, or None when it is gone."""
    try:
        kept_at, reason, kept = store.kept(section, version)
    except FileNotFoundError:
        return None
    try:
        if isinstance(present, Exception):
            raise present
        now = store.section_files(section) | ({store.sections[section].document: present} if present is not None else {})
    except (OSError, ValueError):
        now = None
    return {"version": version, "keptAt": round(kept_at * 1000), "reason": reason, "differences": differences(store.sections[section], kept, now)}


def differences(definition, kept, now):
    """Return [{"what", "kept", "now"}] of each value in the copy that is another one now, or None when they cannot be compared."""
    after = readable(definition, now)
    before = readable(definition, kept)
    if before is None and after:
        before = older(kept.get(definition.document) if kept else None, after)
    if before is None or after is None:
        return None
    return [{"what": title(definition.items, key, field), "kept": shown(value), "now": shown(after.get(key, {}).get(field))}
            for key, item in before.items() for field, value in item.items() if after.get(key, {}).get(field) != value]


def readable(definition, files):
    """Return {key: {field: value}} of a section's files, or None."""
    if files is None or definition.items is None:
        return None
    content = files.get(definition.document)
    try:
        return {} if content is None else (definition.items.entries or definition.items.decode)(content) or {}
    except InvalidData:
        return None


def older(content, now):
    """Return the items of a document that is no longer valid but still names the same items, or None."""
    try:
        document = json.loads(content or b"")
    except ValueError:
        return None
    same = isinstance(document, dict) and all(isinstance(item, dict) for item in document.values()) and document.keys() & now.keys()
    return document if same else None


def title(items, key, field):
    # An item with one value is named by its key alone.
    return items.title(key) if field == "value" else f"{items.title(key)}, {field}"


def shown(value):
    text = "–" if value in (None, "") else value if isinstance(value, str) else json.dumps(value, ensure_ascii=False, default=str)
    return text if len(text) <= LONGEST_VALUE else f"{text[:LONGEST_VALUE]}…"


def report_conflicts(home, statuses):
    """Every signed-in user can read an issue, so it holds none of the values; the form of its fix, for administrators, has them."""
    for section, state in statuses.items():
        home.report(section, [{"error": state["error"]}] if state.get("error") else [], "read")
        home.report(section, [{"error": copy["reason"]} for copy in state["conflicts"]], "conflict", fix={"section": section})


class KeptCopies:
    """What the fix of a section's issue in Repairs shows and deletes."""

    def __init__(self, home, store, actual):
        self.home = home
        self.store = store
        self.actual = actual

    async def read(self, section):
        """Return the versions of the section's kept copies, and what to show of them."""
        copies = (await compared(self.store, self.actual))[section]["conflicts"]
        return [copy["version"] for copy in copies], [line for copy in copies for line in lines(self.home, copy)]

    async def delete(self, section, versions):
        """Delete these copies and show what is left; one already gone is deleted. Return why it was not possible, or nothing."""
        try:
            for version in versions:
                await asyncio.to_thread(self.store.resolve_conflict, section, version)
        except FileNotFoundError:
            # No such section or no version at all; one already deleted does not come here.
            raise
        except OSError as error:
            return error_text(error)
        report_conflicts(self.home, await asyncio.to_thread(described, self.store))
        return ""


def lines(home, copy):
    yield {"item": home.local_time(copy["keptAt"] / 1000), "error": copy["reason"]}
    if copy["differences"] is None:
        yield {"error": "What is different now cannot be listed. Download the copy to compare it."}
    elif not copy["differences"]:
        yield {"error": "Nothing in it is different now."}
    for difference in copy["differences"] or ():
        yield {"item": difference["what"], "error": f"{difference['kept']} → {difference['now']}"}
