"""Reverse proxy settings in Home Assistant's stored HTTP configuration.

Home Assistant documents only its settings page for these. This uses the store behind that page, so check
it on every release; see "Boundaries" in docs/project.md.
"""

from homeassistant.components.http.config import async_get_and_load_store

from ..wanted import APPLIED, REFUSED, WAITING, Outcome, Proxy
from .kind import Kind, on_events

META = ("created_at", "error", "error_message")


def holds(config, wanted):
    return bool(config) and all(config.get(key) == value for key, value in wanted.items())


async def ensure_proxy(hass, proxy):
    """Store new HTTP settings and restart Home Assistant, which reads them only at a start.

    Left pending, they would be on trial after the restart: its frontend would ask every administrator to
    confirm them. So they are promoted before it stops. A trial guards against a port or certificate the server
    cannot start with, and nothing here changes those.
    """
    store = await async_get_and_load_store(hass)
    pending = store.pending
    if holds(store.stable, proxy.settings) and not store.stable.get("error"):
        return None
    if holds(pending, proxy.settings):
        if pending.get("error"):
            # A trial of this setting failed; retrying would restart HA in a loop. A saved change retries.
            return Outcome(REFUSED, pending.get("error_message") or pending["error"])
        if str(store.active_config_type) == "pending":
            # Home Assistant stopped before the promotion.
            await store.async_promote_pending()
            return Outcome(APPLIED, change="promoted")
    config = {key: value for key, value in (store.stable or store.default).items() if key not in META}
    await store.async_set_pending({**config, **proxy.settings})
    # Raises when Home Assistant refuses to restart; the settings then stay pending and the next attempt tries again.
    await hass.services.async_call("homeassistant", "restart", blocking=True)
    await store.async_promote_pending()
    return Outcome(WAITING, "Home Assistant restarts to use it.")


async def look_proxy(hass, proxy):
    """Return the settings in use, or None while Home Assistant was never given any: then nothing was edited."""
    stable = (await async_get_and_load_store(hass)).stable or {}
    return Proxy({key: stable.get(key) for key in proxy.settings}) if stable.keys() & proxy.settings.keys() else None


async def drop_proxy(_hass, _proxy):
    """Without a declaration Home Assistant's settings are left alone."""


# Nothing reports a change of these settings: they only take effect at a start.
KINDS = {Proxy: Kind(on_events(), ensure_proxy, look=look_proxy, drop=drop_proxy)}
