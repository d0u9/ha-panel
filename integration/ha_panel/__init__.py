"""Register the HA Panel integration."""

from hashlib import sha256
from pathlib import Path

import voluptuous as vol
from homeassistant.components import panel_custom
from homeassistant.components.http import StaticPathConfig
from homeassistant.helpers import config_validation as cv

from .api import async_register_api
from .store import PanelStore

DOMAIN = "ha_panel"
CONFIG_SCHEMA = vol.Schema(
    {DOMAIN: vol.Schema({
        vol.Required("title"): cv.string,
        vol.Required("users"): {cv.string: [cv.string]},
    })},
    extra=vol.ALLOW_EXTRA,
)


async def async_setup(hass, config):
    """Register the module, data API and panels."""
    code = Path(__file__).resolve().parent
    module = code / "ha-panel.js"
    digest = await hass.async_add_executor_job(lambda: sha256(module.read_bytes()).hexdigest())
    await hass.http.async_register_static_paths(
        [StaticPathConfig("/ha_panel/ha-panel.js", str(module), False)]
    )
    store = PanelStore(code.parent / "data")
    async_register_api(hass, store)
    title = config[DOMAIN]["title"]
    users = config[DOMAIN]["users"]
    for path, entry in (("ha-panel", None), ("ha-panel-settings", "settings")):
        panel_config = {"title": title, "entry": entry}
        if entry is None:
            panel_config["users"] = users
        await panel_custom.async_register_panel(
            hass,
            frontend_url_path=path,
            webcomponent_name="hapanel-root",
            sidebar_title=title if entry is None else None,
            sidebar_icon="mdi:view-dashboard",
            module_url=f"/ha_panel/ha-panel.js?v={digest}",
            config={DOMAIN: panel_config},
            require_admin=entry is not None,
        )
    return True
