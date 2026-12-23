"""The YAML documents Home Assistant's own editors write: automations, scripts and scenes."""

from pathlib import Path

from homeassistant.const import EVENT_SERVICE_REGISTERED

from ..wanted import WAITING, ExistingDocument, LoadedDocument, Outcome
from .kind import Kind

RELOAD = "reload"
# Each document's integration, whose reload service takes the file into use.
DOCUMENTS = {"automations": "automation", "scripts": "script", "scenes": "scene"}


def listen(hass, run):
    """A document can be loaded once its integration offers the service."""
    async def registered(event):
        if event.data.get("service") == RELOAD and event.data.get("domain") in DOCUMENTS.values():
            await run()

    return [hass.bus.async_listen(EVENT_SERVICE_REGISTERED, registered)]


async def ensure_loaded(hass, document):
    domain = DOCUMENTS[document.name]
    if not hass.services.has_service(domain, RELOAD):
        return Outcome(WAITING, f"{domain}.{RELOAD} is missing.")
    await hass.services.async_call(domain, RELOAD, {}, blocking=True)
    return None


def current_documents(hass):
    return [ExistingDocument(name, Path(hass.config.path(f"{name}.yaml"))) for name in DOCUMENTS]


KINDS = {LoadedDocument: Kind(listen, ensure_loaded, current=current_documents)}
