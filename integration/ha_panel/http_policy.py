"""Apply administrator-authored reverse proxy settings."""

import asyncio
import ipaddress
import json

from .store import InvalidData, Section
from .wanted import APPLIED, FAILED, WAITING, Outcome, Proxy

SECTION = "http"
FILE = "http.json"
EMPTY = b"{}"
HTTP_FIELDS = {"use_x_forwarded_for", "trusted_proxies"}


def decode_http(content):
    """Return the declared proxy settings; an empty object leaves HA's HTTP settings alone."""
    try:
        document = json.loads(content)
        if document == {}:
            return document
        proxies = document["trusted_proxies"]
        if set(document) != HTTP_FIELDS or not isinstance(document["use_x_forwarded_for"], bool):
            raise ValueError()
        # HA stores each network in this canonical form, so declared and stored values compare exactly.
        if not isinstance(proxies, list) or any(str(ipaddress.ip_network(proxy)) != proxy for proxy in proxies):
            raise ValueError()
        return document
    except (ValueError, TypeError, KeyError, AttributeError) as error:
        raise InvalidData("Invalid HTTP configuration.") from error


def validate_http(content):
    decode_http(content)


DEFINITION = Section(FILE, validate_http, default=EMPTY)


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
            content, _, _ = await asyncio.to_thread(self.store.read, SECTION, FILE)
            try:
                settings = decode_http(content)
                outcome = await self.home.ensure(Proxy(settings)) if settings else Outcome(APPLIED)
            except InvalidData as error:
                outcome = Outcome(FAILED, str(error))
            if outcome.state == WAITING:
                self.logger.warning("HTTP configuration not applied yet", extra={"reason": outcome.reason})
            elif outcome.change:
                self.logger.info("HTTP configuration changed", extra={"change": outcome.change})
            self.home.report(SECTION, [{"error": outcome.reason}] if outcome.state == FAILED else [])
