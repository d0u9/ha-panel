"""The YAML documents Home Assistant's own editors write: automations, scripts and scenes."""

from pathlib import Path

from homeassistant.const import EVENT_SERVICE_REGISTERED
from homeassistant.exceptions import HomeAssistantError

from ..wanted import FAILED, WAITING, ExistingDocument, LoadedDocument, Outcome
from .kind import Kind

RELOAD = "reload"
# Each document's integration, whose reload service takes the file into use, and the type of its content.
DOCUMENTS = {"automations": ("automation", list), "scripts": ("script", dict), "scenes": ("scene", list)}


def listen(hass, run):
    """A document can be loaded once its integration offers the service."""
    domains = {domain for domain, _ in DOCUMENTS.values()}

    async def registered(event):
        if event.data.get("service") == RELOAD and event.data.get("domain") in domains:
            await run()

    return [hass.bus.async_listen(EVENT_SERVICE_REGISTERED, registered)]


async def ensure_loaded(hass, document):
    domain, _ = DOCUMENTS[document.name]
    if not hass.services.has_service(domain, RELOAD):
        return Outcome(WAITING, f"{domain}.{RELOAD} is missing.")
    try:
        await hass.services.async_call(domain, RELOAD, {}, blocking=True)
    except HomeAssistantError:
        return Outcome(FAILED, "HA could not reload the YAML configuration.")
    return None


def current_documents(hass):
    return [ExistingDocument(name, Path(hass.config.path(f"{name}.yaml")), shape) for name, (_, shape) in DOCUMENTS.items()]


KINDS = {LoadedDocument: Kind(listen, ensure_loaded, current=current_documents)}
