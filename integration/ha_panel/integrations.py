"""The integrations an administrator declares, each through the adapter that knows its declaration."""

import json

from .items import Items, item_changes
from .matter_adapter import Matter
from .mqtt_adapter import Mqtt
from .store import InvalidData, Section

SECTION = "integrations"
FILE = "integrations.json"
ADAPTERS = {adapter.domain: adapter for adapter in (Mqtt(), Matter())}


def decode_integrations(content):
    try:
        document = json.loads(content)
        if isinstance(document, dict) and all(name in ADAPTERS and ADAPTERS[name].valid(value) for name, value in document.items()):
            return document
    except (ValueError, TypeError) as error:
        raise InvalidData("Invalid or unsupported integration configuration.") from error
    raise InvalidData("Invalid or unsupported integration configuration.")


def validate(content):
    decode_integrations(content)


def decode(content):
    return {name: ADAPTERS[name].normal(item) for name, item in decode_integrations(content).items()}


def encode(items):
    return json.dumps({name: {field: value for field, value in item.items() if value is not None} for name, item in items.items()}).encode()


def wanted(change, secrets):
    return ADAPTERS[change.key].wanted(change, secrets)


def adapter_of(found):
    return next(adapter for adapter in ADAPTERS.values() if isinstance(found, adapter.kind))


ITEMS = Items(decode, encode, item_changes, wanted, lambda found: adapter_of(found).current(found), tuple(adapter.kind for adapter in ADAPTERS.values()),
              lambda name, item: ADAPTERS[name].secrets(item), check_export=lambda found: adapter_of(found).check_export(found))
DEFINITION = Section(FILE, validate, default=b"{}", items=ITEMS)
