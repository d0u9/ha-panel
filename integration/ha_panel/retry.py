"""Schedule one retry for an outstanding operation without periodic idle polling."""

from datetime import timedelta
from homeassistant.helpers.event import async_call_later


class PendingRetry:
    def __init__(self, hass, retry):
        self.hass = hass
        self.retry = retry
        self.cancel = None

    def update(self, needed):
        if needed and self.cancel is None:
            self.cancel = async_call_later(self.hass, timedelta(minutes=1), self.run)
        elif not needed and self.cancel is not None:
            self.cancel()
            self.cancel = None

    async def run(self, _now):
        self.cancel = None
        await self.retry()
