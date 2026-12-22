"""Register HA's editable YAML documents as sections of the configuration package."""

from pathlib import Path
import asyncio
import yaml
from homeassistant.const import EVENT_HOMEASSISTANT_STARTED, EVENT_SERVICE_REGISTERED
from homeassistant.exceptions import HomeAssistantError

from .ha.issues import report_unapplied
from .retry import PendingRetry
from .store import InvalidData, Section


def validate_yaml(content, expected):
    try:
        document = yaml.safe_load(content)
    except yaml.YAMLError as error:
        raise InvalidData("Invalid YAML document.") from error
    if document is not None and not isinstance(document, expected):
        raise InvalidData("Invalid YAML document shape.")


def sections(hass):
    return {
        name: Section(f"{name}.yaml", lambda value, shape=shape: validate_yaml(value, shape),
                      external_path=Path(hass.config.path(f"{name}.yaml")))
        for name, shape in (("automations", list), ("scripts", dict), ("scenes", list))
    }


class NativeYamlPolicy:
    def __init__(self, hass, store, section, changed):
        self.hass = hass
        self.store = store
        self.section = section
        self.changed = changed
        self.lock = asyncio.Lock()
        self.retry_timer = PendingRetry(hass, self.retry)

    def register(self):
        self.hass.bus.async_listen_once(EVENT_HOMEASSISTANT_STARTED, self.retry)
        self.hass.bus.async_listen(EVENT_SERVICE_REGISTERED, self.service_registered)

    async def service_registered(self, event):
        if event.data.get("domain") == self.section.removesuffix("s") and event.data.get("service") == "reload":
            await self.retry(event)

    async def retry(self, _event=None):
        await self.reconcile()

    async def reconcile(self, _event=None):
        async with self.lock:
            pending = await self.hass.async_add_executor_job(self.store.pending, self.section)
            if not pending:
                self.retry_timer.update(False)
                return
            failures, missing = [], []
            domain = self.section.removesuffix("s")
            if not self.hass.services.has_service(domain, "reload"):
                missing.append({"service": f"{domain}.reload"})
            else:
                try:
                    await self.hass.services.async_call(domain, "reload", {}, blocking=True)
                except HomeAssistantError:
                    failures.append({"error": "HA could not reload the YAML configuration."})
                else:
                    await self.hass.async_add_executor_job(self.store.complete, self.section, pending)
            # Missing services retry on registration; a failed reload has no such event.
            self.retry_timer.update(bool(failures))
            report_unapplied(self.hass, self.section, {"failures": failures, "missing": missing})
