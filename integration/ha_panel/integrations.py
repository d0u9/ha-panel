"""Reconcile integration-level declarations with the home's integrations."""

import asyncio
import json

from .credentials import read_credentials
from .mqtt_adapter import Mqtt
from .conflicts import report_conflicts
from .store import InvalidData, Section
from .retry import PendingRetry
from .wanted import APPLIED

SECTION = "integrations"
FILE = "integrations.json"


ADAPTERS = {adapter.domain: adapter for adapter in (Mqtt(),)}


def decode(content):
    try:
        document = json.loads(content)
        if isinstance(document, dict) and all(name in ADAPTERS and ADAPTERS[name].valid(value) for name, value in document.items()):
            return document
    except (ValueError, TypeError) as error:
        raise InvalidData("Invalid or unsupported integration configuration.") from error
    raise InvalidData("Invalid or unsupported integration configuration.")


def required_secrets(content):
    return [key for name, declaration in decode(content).items() for key in ADAPTERS[name].required_secrets(declaration)]


def actual(home, content):
    """The declarations, each replaced by what the home has where it has one."""
    declared = decode(content)
    for name, adapter in ADAPTERS.items():
        for existing in home.current(adapter.kind):
            declared[name] = adapter.export(existing)
    return json.dumps(declared, sort_keys=True).encode()


def definition(home):
    return Section(FILE, decode_document, default=b"{}", required_secrets=required_secrets,
                   project_actual=lambda value: actual(home, value), normalize=lambda value: json.dumps(decode(value), sort_keys=True).encode())


def decode_document(content):
    decode(content)


class IntegrationPolicy:
    def __init__(self, home, store, logger, credentials, changed, retry_seconds):
        self.home = home
        self.store = store
        self.logger = logger
        self.credentials = credentials
        self.changed = changed
        self.lock = asyncio.Lock()
        self.retry_timer = PendingRetry(retry_seconds, self.retry)

    def register(self):
        self.home.watch((), self.start)
        self.home.watch(tuple(adapter.kind for adapter in ADAPTERS.values()), self.edited)

    async def edited(self):
        # A run in progress changes the integration itself.
        if not self.lock.locked():
            await self.reconcile(preserve_live=True)

    async def retry(self):
        if await asyncio.to_thread(self.store.pending, SECTION):
            await self.reconcile()

    async def start(self):
        await self.reconcile(preserve_live=not self.changed)

    async def reconcile(self, preserve_live=False):
        async with self.lock:
            pending, failures = None, []
            try:
                content, _, _ = await asyncio.to_thread(self.store.read, SECTION, FILE)
                declarations = decode(content)
                pending = await asyncio.to_thread(self.store.prepare_pending, SECTION)
                credentials = await asyncio.to_thread(read_credentials, self.credentials)
                for name, declaration in declarations.items():
                    problem = await self.apply(name, declaration, credentials, preserve_live and not pending)
                    if problem:
                        failures.append({"integration": name, "error": problem})
            except (ValueError, OSError) as error:
                # Only the kind: the text of an unexpected error could quote a credential.
                self.logger.warning("Integration configuration not applied", extra={"error": type(error).__name__})
                failures.append({"error": "Integration configuration could not be applied."})
            if not failures:
                await asyncio.to_thread(self.store.complete, SECTION, pending)
            # An unreachable broker may recover without reporting a change.
            self.retry_timer.update(bool(pending and failures))
            self.home.report(SECTION, failures)
            report_conflicts(self.home, await asyncio.to_thread(self.store.statuses))

    async def apply(self, name, declaration, credentials, preserve_live):
        """Return "" once applied or left as edited in the home, else the problem."""
        adapter = ADAPTERS[name]
        if set(adapter.required_secrets(declaration)) - {f"{group}/{key}" for group, values in credentials.items() for key in values}:
            return "Required credentials are missing."
        if preserve_live and any(adapter.export(existing) != declaration for existing in self.home.current(adapter.kind)):
            return ""
        outcome = await self.home.ensure(adapter.wanted(declaration, credentials.get(name, {})))
        return "" if outcome.state == APPLIED else outcome.reason
