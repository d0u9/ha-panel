"""Apply administrator-authored areas, labels and device placement."""

import asyncio
import json

from .store import InvalidData, Section, valid_string
from .wanted import FAILED, WAITING, Area, Device, Label

SECTION = "registry"
FILE = "registry.json"
EMPTY = b'{"areas": {}, "labels": {}, "devices": []}'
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


DEFINITION = Section(FILE, validate_registry, default=EMPTY)


def declared(document):
    """Yield each declared object with the key it is reported under; areas come before the devices placed in them."""
    for kind, wanted, entries in (("area", Area, document["areas"]), ("label", Label, document["labels"])):
        for key, entry in entries.items():
            yield kind, key, wanted(key, **entry)
    for device in document["devices"]:
        yield "device", device["ref"], Device(device["ref"], {field: value for field, value in device.items() if field != "ref"})


class RegistryPolicy:
    def __init__(self, home, store, logger):
        self.home = home
        self.store = store
        self.logger = logger
        self.lock = asyncio.Lock()
        self.status = {"failures": [], "missing": []}

    def register(self):
        self.home.watch((Area, Label, Device), self.reconcile)

    async def reconcile(self):
        async with self.lock:
            content, _, _ = await asyncio.to_thread(self.store.read, SECTION, FILE)
            try:
                document = decode_registry(content)
            except InvalidData as error:
                self.report({"failures": [{"error": str(error)}], "missing": []})
                return
            failures, missing = [], []
            for kind, key, wanted in declared(document):
                outcome = await self.home.ensure(wanted)
                if outcome.state == WAITING:
                    missing.append(key)
                elif outcome.state == FAILED:
                    failures.append({kind: key, "error": outcome.reason})
            self.report({"failures": failures, "missing": missing})

    def report(self, status):
        # Every run reports: an issue stored by an earlier HA run clears on the first clean run.
        self.home.report(SECTION, status["failures"])
        if status == self.status:
            return
        self.status = status
        if status["failures"]:
            self.logger.warning("Registry configuration not fully applied", extra=status)
        elif status["missing"]:
            self.logger.info("Registry configuration waits for objects HA does not have yet", extra=status)
        else:
            self.logger.info("Registry configuration applied")
