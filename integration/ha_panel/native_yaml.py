"""Register the home's editable YAML documents as sections of the configuration package."""

import asyncio
from functools import partial

import yaml

from .retry import PendingRetry
from .store import InvalidData, Section
from .wanted import APPLIED, FAILED, LoadedDocument


# The type of each document's content; the entries of a list are told apart by their id.
SHAPES = {"automations": list, "scripts": dict, "scenes": list}


def validate_yaml(content, expected):
    try:
        document = yaml.safe_load(content)
    except yaml.YAMLError as error:
        raise InvalidData("Invalid YAML document.") from error
    if document is not None and not isinstance(document, expected):
        raise InvalidData("Invalid YAML document shape.")
    if isinstance(document, list):
        ids = [str(entry["id"]) for entry in document if isinstance(entry, dict) and entry.get("id")]
        if len(ids) != len(document) or len(ids) != len(set(ids)):
            raise InvalidData("Every entry needs an id of its own.")


DEFINITIONS = {name: Section(f"{name}.yaml", partial(validate_yaml, expected=shape), default=str(shape()).encode()) for name, shape in SHAPES.items()}


def sections(home):
    return {document.name: DEFINITIONS[document.name]._replace(external_path=document.file) for document in home.current(LoadedDocument)}


class NativeYamlPolicy:
    def __init__(self, home, store, section, retry_seconds):
        self.home = home
        self.store = store
        self.section = section
        self.lock = asyncio.Lock()
        self.retry_timer = PendingRetry(retry_seconds, self.reconcile)

    def register(self):
        self.home.watch((LoadedDocument,), self.reconcile)

    async def reconcile(self):
        async with self.lock:
            try:
                pending = await asyncio.to_thread(self.store.pending, self.section)
            except ValueError as error:
                self.home.report(self.section, [{"error": str(error)}])
                return
            if not pending:
                self.retry_timer.update(False)
                return
            outcome = await self.home.ensure(LoadedDocument(self.section))
            if outcome.state == APPLIED:
                await asyncio.to_thread(self.store.complete, self.section, pending)
            failed = outcome.state == FAILED
            # A document that waits is loaded when the watch reports it; a failed load has no such report.
            self.retry_timer.update(failed)
            self.home.report(self.section, [{"error": outcome.reason}] if failed else [])
