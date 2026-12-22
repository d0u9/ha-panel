"""Apply administrator-authored reverse proxy settings to HA's stored HTTP configuration."""

import asyncio

from homeassistant.components.http.config import async_get_and_load_store
from homeassistant.const import EVENT_HOMEASSISTANT_STARTED
from homeassistant.exceptions import HomeAssistantError

from .ha.issues import report_unapplied
from .store import HTTP_FILE, HTTP_SECTION, InvalidData, decode_http

META = ("created_at", "error", "error_message")


def matches(config, wanted):
    return bool(config) and not config.get("error") and all(config.get(key) == value for key, value in wanted.items())


class HttpPolicy:
    """HA tries a new HTTP setting as pending after a restart, then reverts unless it is promoted."""

    def __init__(self, hass, store, logger):
        self.hass = hass
        self.store = store
        self.logger = logger
        self.lock = asyncio.Lock()

    def register(self):
        # Never earlier: restarting before startup finishes leaves HA half started.
        self.hass.bus.async_listen(EVENT_HOMEASSISTANT_STARTED, self.reconcile)

    async def reconcile(self, _event=None):
        async with self.lock:
            content, _, _ = await self.hass.async_add_executor_job(self.store.read, HTTP_SECTION, HTTP_FILE)
            try:
                wanted = decode_http(content)
                failures = await self.apply(wanted) if wanted else []
            except (InvalidData, HomeAssistantError) as error:
                failures = [str(error)]
            report_unapplied(self.hass, HTTP_SECTION, {"failures": failures})

    async def apply(self, wanted):
        store = await async_get_and_load_store(self.hass)
        pending = store.pending
        if matches(store.stable, wanted):
            return []
        if matches(pending, wanted) and str(store.active_config_type) == "pending":
            await store.async_promote_pending()
            self.logger.info("HTTP configuration promoted")
            return []
        if pending and pending.get("error") and all(pending.get(key) == value for key, value in wanted.items()):
            # A trial of this setting failed; retrying would restart HA in a loop. A saved change retries.
            return [pending.get("error_message") or pending["error"]]
        config = {key: value for key, value in (store.stable or store.default).items() if key not in META}
        await store.async_set_pending({**config, **wanted})
        self.logger.warning("HTTP configuration changed; Home Assistant restarts to try it")
        await self.hass.services.async_call("homeassistant", "restart")
        return []
