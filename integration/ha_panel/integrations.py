"""Reconcile integration-level declarations through HA config flows."""

import asyncio
import json

from homeassistant.const import EVENT_HOMEASSISTANT_STARTED
from homeassistant.helpers.dispatcher import async_dispatcher_connect
from homeassistant.config_entries import SIGNAL_CONFIG_ENTRY_CHANGED
from homeassistant.exceptions import HomeAssistantError

from .credentials import read_credentials
from .mqtt_adapter import Mqtt
from .conflicts import report_conflicts
from .ha.issues import report_unapplied
from .store import InvalidData, Section
from .retry import PendingRetry

SECTION = "integrations"
FILE = "integrations.json"


ADAPTERS = {adapter.domain: adapter for adapter in (Mqtt(),)}


def decode(content):
    try:
        document = json.loads(content)
        if isinstance(document, dict) and all(name in ADAPTERS and ADAPTERS[name].valid(value) for name, value in document.items()):
            return document
    except (ValueError, TypeError):
        pass
    raise InvalidData("Invalid or unsupported integration configuration.")


def required_secrets(content):
    return [key for name, declaration in decode(content).items() for key in ADAPTERS[name].required_secrets(declaration)]


def actual(hass, content):
    declared = decode(content)
    for name, adapter in ADAPTERS.items():
        entries = hass.config_entries.async_entries(name)
        if len(entries) == 1 and (projected := adapter.export(entries[0])) is not None:
            declared[name] = projected
    return json.dumps(declared, sort_keys=True).encode()


def definition(hass):
    return Section(FILE, decode_document, default=b"{}", required_secrets=required_secrets,
                   project_actual=lambda value: actual(hass, value), normalize=lambda value: json.dumps(decode(value), sort_keys=True).encode())


def decode_document(content):
    decode(content)


class IntegrationPolicy:
    def __init__(self, hass, home, store, credentials, changed):
        self.hass = hass
        self.home = home
        self.store = store
        self.credentials = credentials
        self.changed = changed
        self.lock = asyncio.Lock()
        self.retry_timer = PendingRetry(hass, self.retry)

    def register(self):
        self.hass.bus.async_listen_once(EVENT_HOMEASSISTANT_STARTED, self.start)
        async_dispatcher_connect(self.hass, SIGNAL_CONFIG_ENTRY_CHANGED, self.entry_changed)

    async def entry_changed(self, _change, entry):
        if entry.domain in ADAPTERS and not self.lock.locked():
            await self.reconcile(preserve_live=True)

    async def retry(self, _event=None):
        if await self.hass.async_add_executor_job(self.store.pending, SECTION):
            await self.reconcile()

    async def start(self, _event):
        await self.reconcile(preserve_live=not self.changed)

    async def reconcile(self, _event=None, preserve_live=False):
        async with self.lock:
            failures = []
            pending = None
            try:
                content, _, _ = await self.hass.async_add_executor_job(self.store.read, SECTION, FILE)
                declarations = decode(content)
                pending = await self.hass.async_add_executor_job(self.store.prepare_pending, SECTION)
                credentials = await self.hass.async_add_executor_job(read_credentials, self.credentials)
                for name, declaration in declarations.items():
                    adapter = ADAPTERS[name]
                    if set(adapter.required_secrets(declaration)) - {f"{group}/{key}" for group, values in credentials.items() for key in values}:
                        failures.append({"integration": name, "error": "Required credentials are missing."})
                        continue
                    entries = self.hass.config_entries.async_entries(name)
                    if preserve_live and entries and not pending:
                        if len(entries) == 1 and (projected := adapter.export(entries[0])) is not None and projected != declaration:
                            continue
                    problem = await adapter.apply(self.hass, declaration, credentials)
                    if problem:
                        failures.append({"integration": name, "error": problem})
            except (ValueError, OSError, HomeAssistantError):
                failures.append({"error": "Integration configuration could not be applied."})
            if not failures:
                await self.hass.async_add_executor_job(self.store.complete, SECTION, pending)
            # An unreachable broker may recover without emitting a config-entry event.
            self.retry_timer.update(bool(pending and failures))
            report_unapplied(self.hass, SECTION, {"failures": failures, "missing": []})
            report_conflicts(self.home, await self.hass.async_add_executor_job(self.store.statuses))
