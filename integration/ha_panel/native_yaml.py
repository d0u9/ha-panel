"""The home's own YAML documents: automations, scripts and scenes, applied entry by entry.

The home's file is the only place that holds them. An item is a whole entry, declared and kept as YAML text: its
order has a meaning, which not every program keeps in a mapping, and YAML has values that JSON has not.
"""

from collections import Counter
from functools import partial
import json

try:
    import yaml
except ImportError:
    # An export is merged where there may be none; that compares texts and reads no YAML.
    yaml = None

from .items import Items, item_changes
from .store import InvalidData, Section
from .wanted import LoadedDocument

# The type of each document's content; the entries of a list are told apart by their id.
# In the order they are applied: automations use scripts and scenes, scripts use scenes.
SHAPES = {"scenes": list, "scripts": dict, "automations": list}


def fastest(name):
    """The home's file is read for every change, which what is written in C makes fast enough; not every platform has it."""
    return getattr(yaml, f"C{name}", None) or getattr(yaml, name)


def load(content):
    return yaml.load(content, Loader=fastest("SafeLoader"))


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
    return yaml.dump(value, Dumper=fastest("SafeDumper"), sort_keys=False, allow_unicode=True)


def keyed(document):
    """Return the (key, entry) pairs; the key of a list entry without an id is None."""
    if isinstance(document, dict):
        return [(str(key), entry) for key, entry in document.items()]
    return [(str(entry["id"]) if isinstance(entry, dict) and entry.get("id") else None, entry) for entry in document]


def joined(pairs, shape):
    return as_text(dict(pairs) if shape is dict else [entry for _, entry in pairs]).encode()


def body(entry):
    """Return an entry without its id, which is the item's name."""
    return {field: value for field, value in entry.items() if field != "id"} if isinstance(entry, dict) else entry


def bodies(content, shape):
    """Return the (key, text of the entry) pairs of a file; a script's id is its key, so it has nothing to leave out."""
    return [(key, as_text(entry if shape is dict else body(entry))) for key, entry in keyed(parse(content, shape))]


def entries(content, shape):
    """Return the items of a file the home's editors write; an entry without an id of its own is none."""
    pairs = bodies(content, shape)
    times = Counter(key for key, _ in pairs)
    return {key: {"entry": text} for key, text in pairs if key and times[key] == 1}


def unnamed(content, shape):
    """Name the entries of a file that are no items, for want of an id of their own."""
    pairs = keyed(parse(content, shape))
    times = Counter(key for key, _ in pairs)
    return [str(entry.get("alias") or entry.get("name") or key or position) if isinstance(entry, dict) else str(position)
            for position, (key, entry) in enumerate(pairs, 1) if not key or times[key] > 1]


def written(content):
    """Return the items of a declared document, {id: {"entry": YAML text}}, as somebody wrote them."""
    try:
        document = json.loads(content)
        if any(not key or set(item) != {"entry"} or not isinstance(item["entry"], str) for key, item in document.items()):
            raise ValueError()
    except (ValueError, TypeError, AttributeError) as error:
        raise InvalidData("Every entry needs an id and its YAML text.") from error
    return document


def decode(content, shape):
    """Return the same with one text for all that mean the same."""
    return {key: {"entry": as_text(declared(item["entry"], shape))} for key, item in written(content).items()}


def declared(text, shape):
    entry = parse(text, dict)
    if shape is list and "id" in entry:
        raise InvalidData("The id of an entry is its name and not part of its text.")
    return entry


def encode(items):
    return json.dumps(items, ensure_ascii=False).encode()


def edit(content, change, shape):
    """Make one change in the home's file; return the new content and whether that loses comments.

    Every other entry keeps its value and place. A file that has the entry as wanted stays as it is.
    """
    document = parse(content, shape)
    pairs = keyed(document)
    found = [text for key, text in bodies(content, shape) if key == change.key]
    if len(found) > 1:
        raise InvalidData("Home Assistant's file has this entry more than once.")
    texts = [] if change.after is None else [change.after["entry"]]
    if found == texts:
        return content, False
    new = [({} if shape is dict else {"id": change.key}) | load(text) for text in texts]
    changed = []
    for key, entry in pairs:
        changed += [(key, other) for other in new] if key == change.key else [(key, entry)]
    if not found:
        changed += [(change.key, entry) for entry in new]
    # Writing a value keeps each # in it, so one that is missing then began a comment.
    return joined(changed, shape), content.count(b"#") > as_text(document).encode().count(b"#")


def validate(content, shape):
    decode(content, shape)


def wanted(name, _change, _secrets):
    """Written or removed, the home then takes its file into use."""
    return LoadedDocument(name)


ITEMS = {
    name: Items(partial(decode, shape=shape), encode, item_changes, partial(wanted, name), dict, (LoadedDocument,),
                written=written, entries=partial(entries, shape=shape), unnamed=partial(unnamed, shape=shape), edit=partial(edit, shape=shape))
    for name, shape in SHAPES.items()
}
DEFINITIONS = {name: Section(f"{name}.json", partial(validate, shape=shape), default=b"{}", items=ITEMS[name]) for name, shape in SHAPES.items()}


def sections(home):
    return {document.name: DEFINITIONS[document.name]._replace(external_path=document.file) for document in home.current(LoadedDocument)}
