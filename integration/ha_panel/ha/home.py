"""The home as the panel sees it, backed by a running Home Assistant."""

from homeassistant.const import EVENT_HOMEASSISTANT_STARTED
from homeassistant.exceptions import HomeAssistantError

from ..wanted import APPLIED, FAILED, Outcome
from . import accounts, connections, documents, entities, mqtt, proxy, registries
from .issues import UNAPPLIED, report_issue
from .release import check_release
from .serve import serve, serve_file, serve_page

KINDS = {kind: entry for module in (accounts, connections, documents, entities, mqtt, proxy, registries) for kind, entry in module.KINDS.items()}


class Home:
    def __init__(self, hass):
        self.hass = hass

    async def ensure(self, wanted):
        """Bring one wanted object about and return its Outcome; an object already as wanted is not written."""
        try:
            return await KINDS[type(wanted)].ensure(self.hass, wanted) or Outcome(APPLIED)
        except (ValueError, HomeAssistantError) as error:
            return Outcome(FAILED, str(error))

    async def read(self, kind):
        """Return every object of this kind the home has."""
        return await KINDS[kind].read(self.hass)

    def current(self, kind):
        """Return the same at once, also from a worker thread, for a kind that allows it."""
        return KINDS[kind].current(self.hass)

    def watch(self, kinds, changed):
        """Await changed() when an object of these kinds changes and once Home Assistant started and is set up; return the cancel."""

        async def run(*_event):
            await changed()

        async def started(_event):
            # Home Assistant offers no cancel for this listener; an empty cancels means the watch ended.
            accounts.after_onboarding(self.hass, lambda: cancels and self.hass.async_create_task(changed()))
            await changed()

        cancels = [self.hass.bus.async_listen(EVENT_HOMEASSISTANT_STARTED, started)]
        cancels += [stop for kind in kinds for stop in KINDS[kind].listen(self.hass, run)]

        def cancel():
            while cancels:
                cancels.pop()()

        return cancel

    def report(self, section, failures, kind=UNAPPLIED):
        """Show the section's failures of one kind to administrators; none clears an earlier report."""
        report_issue(self.hass, kind, section, failures)

    async def check_release(self):
        """Tell administrators when this panel was not tested with the home's release."""
        await check_release(self.hass)

    def serve(self, offers):
        """Offer each Route, Message and Stream to the panel's frontend."""
        for offer in offers:
            serve(self.hass, offer)

    async def serve_file(self, path, file):
        await serve_file(self.hass, path, file)

    async def serve_page(self, module_url, page):
        await serve_page(self.hass, module_url, page)
