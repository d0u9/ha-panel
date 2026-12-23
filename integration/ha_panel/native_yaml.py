"""Register the home's editable YAML documents as sections of the configuration package."""

import asyncio

import yaml

from .retry import PendingRetry
from .store import InvalidData, Section
from .wanted import APPLIED, FAILED, LoadedDocument


def validate_yaml(content, expected):
    try:
        document = yaml.safe_load(content)
    except yaml.YAMLError as error:
        raise InvalidData("Invalid YAML document.") from error
    if document is not None and not isinstance(document, expected):
        raise InvalidData("Invalid YAML document shape.")


def sections(home):
    return {
        document.name: Section(document.file.name, lambda value, shape=document.shape: validate_yaml(value, shape), external_path=document.file)
        for document in home.current(LoadedDocument)
    }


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
