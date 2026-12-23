"""The home as the panel sees it, backed by a running Home Assistant."""

from homeassistant.const import EVENT_HOMEASSISTANT_CLOSE, EVENT_HOMEASSISTANT_STARTED
from homeassistant.core import CoreState
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers.event import async_call_later

from ..wanted import APPLIED, FAILED, WAITING, Outcome
from . import accounts, connections, documents, entities, mqtt, onboarding, proxy, registries
from .issues import UNAPPLIED, report_issue
from .release import check_release
from .serve import serve, serve_file, serve_page

KINDS = {kind: entry for module in (accounts, connections, documents, entities, mqtt, onboarding, proxy, registries) for kind, entry in module.KINDS.items()}

STOPPING = Outcome(WAITING, "Home Assistant is stopping.")


class Home:
    def __init__(self, hass):
        self.hass = hass

    def onboarded(self):
        return accounts.onboarded(self.hass)

    async def ensure(self, wanted):
        """Bring one wanted object about and return its Outcome; an object already as wanted is not written."""
        return await self.change(KINDS[type(wanted)], "ensure", wanted)

    async def drop(self, wanted):
        """Undo one wanted object and return its Outcome; one already gone is not touched."""
        return await self.change(KINDS[type(wanted)], "drop", wanted)

    async def change(self, kind, change, wanted):
        if kind.after_onboarding and not self.onboarded():
            return Outcome(WAITING, "Waiting for onboarding.")
        if self.hass.is_stopping:
            return STOPPING
        try:
            outcome = await getattr(kind, change)(self.hass, wanted) or Outcome(APPLIED)
        except (ValueError, HomeAssistantError) as error:
            outcome = Outcome(FAILED, str(error))
        # What changes while Home Assistant stops may miss its last save, so it does not count as applied.
        return STOPPING if self.hass.is_stopping else outcome

    async def unfinished(self, wanted):
        """Whether an interruption left this object half made; it is then made again."""
        check = KINDS[type(wanted)].unfinished
        return check is not None and await check(self.hass, wanted)

    async def look(self, wanted):
        """Return this object as the home has it, or None when it has none."""
        return await KINDS[type(wanted)].look(self.hass, wanted)

    async def read(self, kind):
        """Return every object of this kind the home has."""
        return await KINDS[kind].read(self.hass)

    def current(self, kind):
        """Return the same at once, also from a worker thread, for a kind that allows it."""
        return KINDS[kind].current(self.hass)

    def watch(self, kinds, changed):
        """Await changed() when an object of these kinds changes and once Home Assistant started and is set up; return the cancel."""

        async def run(*_event):
            # started() comes for what changes earlier. What is changed then is saved only minutes later.
            if self.hass.state is CoreState.running:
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

    def when_saved(self, seconds, saved):
        """Await saved() once Home Assistant wrote what was changed until now, so many seconds later or once it stopped; return the cancel."""

        async def run(_now):
            cancel()
            await saved()

        cancels = [async_call_later(self.hass, seconds, run), self.hass.bus.async_listen(EVENT_HOMEASSISTANT_CLOSE, run)]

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
