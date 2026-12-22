"""Apply administrator-authored reverse proxy settings."""

import asyncio

from .store import HTTP_FILE, HTTP_SECTION, InvalidData, decode_http
from .wanted import APPLIED, FAILED, WAITING, Outcome, Proxy


class HttpPolicy:
    def __init__(self, home, store, logger):
        self.home = home
        self.store = store
        self.logger = logger
        self.lock = asyncio.Lock()

    def register(self):
        # Never earlier: applying restarts the home, and restarting before startup finishes leaves it half started.
        self.home.watch((), self.reconcile)

    async def reconcile(self):
        async with self.lock:
            content, _, _ = await asyncio.to_thread(self.store.read, HTTP_SECTION, HTTP_FILE)
            try:
                settings = decode_http(content)
                outcome = await self.home.ensure(Proxy(settings)) if settings else Outcome(APPLIED)
            except InvalidData as error:
                outcome = Outcome(FAILED, str(error))
            if outcome.state == WAITING:
                self.logger.warning("HTTP configuration not applied yet", extra={"reason": outcome.reason})
            elif outcome.change:
                self.logger.info("HTTP configuration changed", extra={"change": outcome.change})
            self.home.report(HTTP_SECTION, [outcome.reason] if outcome.state == FAILED else [])
