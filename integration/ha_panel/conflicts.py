"""Show administrators the sections that cannot be read, and the copies kept of what was replaced."""

import asyncio
import json

from .store import InvalidData

LONGEST_VALUE = 100


def described(store):
    """Return the store's status of each section, with every kept copy as an administrator can judge it."""
    return {section: state | {"conflicts": [copy for version in state["conflicts"] if (copy := describe(store, section, version))]}
            for section, state in store.statuses().items()}


def describe(store, section, version):
    """Return when and why a copy was kept and what it has that is different now, or None when it is gone."""
    try:
        kept_at, reason, kept = store.kept(section, version)
    except FileNotFoundError:
        return None
    try:
        now = store.section_files(section)
    except (OSError, ValueError):
        now = None
    return {"version": version, "keptAt": round(kept_at * 1000), "reason": reason, "differences": differences(store.sections[section], kept, now)}


def differences(definition, kept, now):
    """Return [{"what", "kept", "now"}] of each value in the copy that is another one now, or None when they cannot be compared."""
    before, after = readable(definition, kept), readable(definition, now)
    if before is None or after is None:
        return None
    return [{"what": title(definition.items, key, field), "kept": shown(value), "now": shown(after.get(key, {}).get(field))}
            for key, item in before.items() for field, value in item.items() if after.get(key, {}).get(field) != value]


def readable(definition, files):
    """Return {key: {field: value}} of a section's files; a document in an older format is still read when it has that shape."""
    if files is None or definition.items is None:
        return None
    content = files.get(definition.document)
    if content is None:
        return {}
    try:
        return (definition.items.entries or definition.items.decode)(content) or {}
    except InvalidData:
        try:
            document = json.loads(content)
        except ValueError:
            return None
        return document if isinstance(document, dict) and all(isinstance(item, dict) for item in document.values()) else None


def title(items, key, field):
    # An item with one value is named by its key alone.
    return items.title(key) if field == "value" else f"{items.title(key)}, {field}"


def shown(value):
    text = "–" if value in (None, "") else value if isinstance(value, str) else json.dumps(value, ensure_ascii=False, default=str)
    return text if len(text) <= LONGEST_VALUE else f"{text[:LONGEST_VALUE]}…"


def report_conflicts(home, statuses):
    for section, state in statuses.items():
        home.report(section, [{"error": state["error"]}] if state.get("error") else [], "read")
        copies = state["conflicts"]
        fix = {"section": section, "versions": ",".join(copy["version"] for copy in copies)}
        home.report(section, [line for copy in copies for line in lines(home, copy)], "conflict", fix=fix)


def lines(home, copy):
    yield {"item": home.local_time(copy["keptAt"] / 1000), "error": copy["reason"]}
    if copy["differences"] is None:
        yield {"error": "What is different now cannot be listed. Download the copy to compare it."}
    elif not copy["differences"]:
        yield {"error": "Nothing in it is different now."}
    for difference in copy["differences"] or ():
        yield {"item": difference["what"], "error": f"{difference['kept']} → {difference['now']}"}


async def delete_copies(home, store, section, versions):
    """Delete these kept copies and show what is left; one already gone is deleted. Return whether that was possible."""
    try:
        for version in versions:
            await asyncio.to_thread(store.resolve_conflict, section, version)
    except FileNotFoundError:
        # No such section or no version at all; one already deleted does not come here.
        raise
    except OSError:
        return False
    report_conflicts(home, await asyncio.to_thread(described, store))
    return True
