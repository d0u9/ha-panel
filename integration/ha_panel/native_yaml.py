"""The home's own YAML documents: automations, scripts and scenes, applied entry by entry.

The home's file is the only place that holds them. An item is a whole entry, kept as YAML text: its
order has a meaning, and YAML has values that JSON has not.
"""

from collections import Counter
from functools import partial

import yaml

from .items import Items, item_changes
from .store import InvalidData, Section
from .wanted import LoadedDocument

# The type of each document's content; the entries of a list are told apart by their id.
# In the order they are applied: automations use scripts and scenes, scripts use scenes.
SHAPES = {"scenes": list, "scripts": dict, "automations": list}


# The home's file is read for every change, which the loader and dumper written in C make fast enough; not every platform has them.
LOADER = getattr(yaml, "CSafeLoader", None) or yaml.SafeLoader
DUMPER = getattr(yaml, "CSafeDumper", None) or yaml.SafeDumper


def load(content):
    return yaml.load(content, Loader=LOADER)


def parse(content, shape):
    try:
        document = load(content)
    except (yaml.YAMLError, ValueError) as error:
        raise InvalidData("Invalid YAML document.") from error
    if document is None:
        return shape()
    if not isinstance(document, shape):
        raise InvalidData("Invalid YAML document shape.")
    return document


def as_text(value):
    return yaml.dump(value, Dumper=DUMPER, sort_keys=False, allow_unicode=True)


def keyed(document):
    """Return the (key, entry) pairs; the key of a list entry without an id is None."""
    if isinstance(document, dict):
        return [(str(key), entry) for key, entry in document.items()]
    return [(str(entry["id"]) if isinstance(entry, dict) and entry.get("id") else None, entry) for entry in document]


def joined(pairs, shape):
    return as_text(dict(pairs) if shape is dict else [entry for _, entry in pairs]).encode()


def entries(content, shape):
    """Return the items of a file the home's editors write; an entry without an id of its own is none."""
    pairs = keyed(parse(content, shape))
    times = Counter(key for key, _ in pairs)
    return {key: {"entry": as_text(entry)} for key, entry in pairs if key and times[key] == 1}


def decode(content, shape):
    """Return the items of a declared document, in which every entry has an id of its own."""
    keys = [key for key, _ in keyed(parse(content, shape))]
    if None in keys or len(keys) != len(set(keys)):
        raise InvalidData("Every entry needs an id of its own.")
    return entries(content, shape)


def encode(items, shape):
    return joined([(key, load(item["entry"])) for key, item in items.items()], shape)


def edit(content, change, shape):
    """Make one change in the home's file; return the new content and whether that loses comments.

    Every other entry keeps its value and place. A file that has the entry as wanted stays as it is.
    """
    document = parse(content, shape)
    pairs = keyed(document)
    found = [entry for key, entry in pairs if key == change.key]
    if len(found) > 1:
        raise InvalidData("Home Assistant's file has this entry more than once.")
    declared = [] if change.after is None else [load(change.after["entry"])]
    if [as_text(entry) for entry in found] == [as_text(entry) for entry in declared]:
        return content, False
    changed = []
    for key, entry in pairs:
        changed += [(key, other) for other in declared] if key == change.key else [(key, entry)]
    if not found:
        changed += [(change.key, entry) for entry in declared]
    # Writing a value keeps each # in it, so one that is missing then began a comment.
    return joined(changed, shape), content.count(b"#") > as_text(document).encode().count(b"#")


def validate(content, shape):
    decode(content, shape)


def wanted(name, _change, _secrets):
    """Written or removed, the home then takes its file into use."""
    return LoadedDocument(name)


ITEMS = {
    name: Items(partial(decode, shape=shape), partial(encode, shape=shape), item_changes, partial(wanted, name), dict, (LoadedDocument,),
                entries=partial(entries, shape=shape), edit=partial(edit, shape=shape))
    for name, shape in SHAPES.items()
}
DEFINITIONS = {name: Section(f"{name}.yaml", partial(validate, shape=shape), default=str(shape()).encode(), items=ITEMS[name]) for name, shape in SHAPES.items()}


def sections(home):
    return {document.name: DEFINITIONS[document.name]._replace(external_path=document.file) for document in home.current(LoadedDocument)}
