"""Apply administrator-authored areas, labels and device placement."""

import asyncio

from .store import InvalidData, REGISTRY_FILE, REGISTRY_SECTION, decode_registry
from .wanted import FAILED, WAITING, Area, Device, Label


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
            content, _, _ = await asyncio.to_thread(self.store.read, REGISTRY_SECTION, REGISTRY_FILE)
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
        self.home.report(REGISTRY_SECTION, status["failures"])
        if status == self.status:
            return
        self.status = status
        if status["failures"]:
            self.logger.warning("Registry configuration not fully applied", extra=status)
        elif status["missing"]:
            self.logger.info("Registry configuration waits for objects HA does not have yet", extra=status)
        else:
            self.logger.info("Registry configuration applied")
