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
from . import accounts, devices, integrations, native_yaml
from .entity_policy import EntityPolicy
from .http_policy import HttpPolicy
from .ha.home import Home
from .ha.issues import DOMAIN, report_conflicts, report_issue
from .distribution import N8N_SCHEMA, async_register_distribution_api
from .registry_policy import RegistryPolicy
from .store import APPLIED_FILE, HTTP_SECTION, POLICY_SECTION, REGISTRY_SECTION, PanelStore
from .users import async_track_users

LOGGER = logging.getLogger(__name__)
CONFIG_SCHEMA = vol.Schema(
    {DOMAIN: vol.Schema({
        vol.Required("title"): cv.string,
        vol.Required("users"): {cv.string: [cv.string]},
        vol.Optional("n8n"): N8N_SCHEMA,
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
    native = native_yaml.sections(hass)
    sections = {accounts.SECTION: accounts.DEFINITION, devices.SECTION: devices.definition(hass),
                integrations.SECTION: integrations.definition(hass)} | native
    store = PanelStore(Path(hass.config.path(DOMAIN, "data")), sections)
    report = {}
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
            report_issue(hass, "desired", section, [{"error": "Desired package could not be applied."}] if status.startswith("failed") else [])
    report_conflicts(hass, await hass.async_add_executor_job(store.statuses))
    policy = EntityPolicy(hass, store)
    reconcilers = {
        REGISTRY_SECTION: RegistryPolicy(Home(hass), store, LOGGER),
        POLICY_SECTION: policy,
        HTTP_SECTION: HttpPolicy(hass, store, LOGGER),
        accounts.SECTION: accounts.AccountPolicy(hass, store, LOGGER, config[DOMAIN].get("credentials")),
        devices.SECTION: devices.DevicePolicy(hass, store, LOGGER, config[DOMAIN].get("credentials")),
    }
    reconcilers[integrations.SECTION] = integrations.IntegrationPolicy(hass, store, config[DOMAIN].get("credentials"), report.get(integrations.SECTION) == "applied")
    reconcilers.update({name: native_yaml.NativeYamlPolicy(hass, store, name, report.get(name) == "applied") for name in native})
    for reconciler in reconcilers.values():
        reconciler.register()
    async_register_api(hass, store, policy, reconcilers)
    async_register_distribution_api(hass, config[DOMAIN].get("n8n"))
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

    for path, entry in (("ha-panel-settings", "settings"), ("ha-panel-entity-manager", "entity-manager"), ("ha-panel-distribution", "distribution"), ("ha-panel-automations", "automations"), ("ha-panel-system-health", "system-health")):
        await register(path, entry)
    await async_track_users(hass, config[DOMAIN]["users"], LOGGER, lambda users: register("ha-panel", None, users=users))
    return True
