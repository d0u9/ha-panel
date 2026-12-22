"""The home as the panel sees it, backed by a running Home Assistant."""

from homeassistant.const import EVENT_HOMEASSISTANT_STARTED
from homeassistant.exceptions import HomeAssistantError

from ..wanted import APPLIED, FAILED, Outcome
from . import entities, registries
from .issues import UNAPPLIED, report_issue
from .serve import serve, serve_file, serve_page

KINDS = registries.KINDS | entities.KINDS


class Home:
    def __init__(self, hass):
        self.hass = hass

    async def ensure(self, wanted):
        """Bring one wanted object about and return its Outcome; an object already as wanted is not written."""
        try:
            return KINDS[type(wanted)].ensure(self.hass, wanted) or Outcome(APPLIED)
        except (ValueError, HomeAssistantError) as error:
            return Outcome(FAILED, str(error))

    def watch(self, kinds, changed):
        """Await changed() when an object of these kinds changes and once Home Assistant started; return the cancel."""

        async def run(_event):
            await changed()

        events = (EVENT_HOMEASSISTANT_STARTED, *(KINDS[kind].event for kind in kinds))
        cancels = [self.hass.bus.async_listen(event, run) for event in events]

        def cancel():
            for stop in cancels:
                stop()

        return cancel

    def report(self, section, failures, kind=UNAPPLIED):
        """Show the section's failures of one kind to administrators; none clears an earlier report."""
        report_issue(self.hass, kind, section, failures)

    def serve(self, offers):
        """Offer each Route, Message and Stream to the panel's frontend."""
        for offer in offers:
            serve(self.hass, offer)

    async def serve_file(self, path, file):
        await serve_file(self.hass, path, file)

    async def serve_page(self, module_url, page):
        await serve_page(self.hass, module_url, page)
