"""Register the HA Panel integration."""

from hashlib import sha256
import logging
from pathlib import Path

import voluptuous as vol
from homeassistant.components import frontend, panel_custom
from homeassistant.components.http import StaticPathConfig
from homeassistant.helpers import config_validation as cv

from .api import async_register_api
from .compat import async_check_version
from . import accounts, devices
from .entity_policy import EntityPolicy
from .http_policy import HttpPolicy
from .issues import DOMAIN
from .distribution import DATA_HUB_SCHEMA, async_register_distribution_api
from .registry_policy import RegistryPolicy
from .store import APPLIED_FILE, HTTP_SECTION, POLICY_SECTION, REGISTRY_SECTION, PanelStore
from .users import async_track_users

LOGGER = logging.getLogger(__name__)
CONFIG_SCHEMA = vol.Schema(
    {DOMAIN: vol.Schema({
        vol.Required("title"): cv.string,
        vol.Required("users"): {cv.string: [cv.string]},
        vol.Optional("data_hub"): DATA_HUB_SCHEMA,
        vol.Optional("desired"): cv.string,
        vol.Optional("credentials"): cv.string,
    })},
    extra=vol.ALLOW_EXTRA,
)


async def async_setup(hass, config):
    """Register the module, data API and panels."""
    await async_check_version(hass, DOMAIN)
    code = Path(__file__).resolve().parent
    module = code / "ha-panel.js"
    digest = await hass.async_add_executor_job(lambda: sha256(module.read_bytes()).hexdigest())
    await hass.http.async_register_static_paths(
        [StaticPathConfig("/ha_panel/ha-panel.js", str(module), False)]
    )
    store = PanelStore(Path(hass.config.path(DOMAIN, "data")), {accounts.SECTION: accounts.DEFINITION, devices.SECTION: devices.DEFINITION})
    desired = config[DOMAIN].get("desired")
    if desired:
        try:
            report = await hass.async_add_executor_job(store.apply_desired, desired)
        except OSError as error:
            # The panel still starts with the stored configuration; the next startup retries.
            report = {APPLIED_FILE: f"failed: {error!r}"}
        for section, status in report.items():
            level = logging.WARNING if status.startswith("failed") else logging.INFO
            LOGGER.log(level, "Desired panel section reconciled", extra={"section": section, "status": status})
    policy = EntityPolicy(hass, store)
    reconcilers = {
        REGISTRY_SECTION: RegistryPolicy(hass, store, LOGGER),
        POLICY_SECTION: policy,
        HTTP_SECTION: HttpPolicy(hass, store, LOGGER),
        accounts.SECTION: accounts.AccountPolicy(hass, store, LOGGER, config[DOMAIN].get("credentials")),
        devices.SECTION: devices.DevicePolicy(hass, store, LOGGER, config[DOMAIN].get("credentials")),
    }
    for reconciler in reconcilers.values():
        reconciler.register()
    async_register_api(hass, store, policy, reconcilers)
    async_register_distribution_api(hass, config[DOMAIN].get("data_hub"))
    title = config[DOMAIN]["title"]
    module_url = f"/ha_panel/ha-panel.js?v={digest}"

    async def register(path, entry, **extra):
        # Removing first lets the users table be published again when HA's users change.
        frontend.async_remove_panel(hass, path, warn_if_unknown=False)
        await panel_custom.async_register_panel(
            hass,
            frontend_url_path=path,
            webcomponent_name="hapanel-root",
            sidebar_title=title if entry is None else None,
            sidebar_icon="mdi:view-dashboard",
            module_url=module_url,
            config={DOMAIN: {"title": title, "entry": entry} | extra},
            require_admin=entry is not None,
        )

    for path, entry in (("ha-panel-settings", "settings"), ("ha-panel-entity-manager", "entity-manager"), ("ha-panel-distribution", "distribution")):
        await register(path, entry)
    await async_track_users(hass, config[DOMAIN]["users"], LOGGER, lambda users: register("ha-panel", None, users=users))
    return True
