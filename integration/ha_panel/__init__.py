"""Register the HA Panel integration."""

from hashlib import sha256
import logging
from pathlib import Path

from homeassistant.helpers.aiohttp_client import async_get_clientsession

from . import accounts, devices, integrations, native_yaml
from .api import PanelApi
from .compat import async_check_version
from .conflicts import report_conflicts
from .distribution import DistributionGateway
from .entity_policy import EntityPolicy
from .ha.config import CONFIG_SCHEMA  # noqa: F401 - Home Assistant reads it from here
from .ha.home import Home
from .ha.issues import DOMAIN
from .http_policy import HttpPolicy
from .registry_policy import RegistryPolicy
from .serving import Page
from .store import APPLIED_FILE, HTTP_SECTION, POLICY_SECTION, REGISTRY_SECTION, PanelStore
from .users import async_track_users

LOGGER = logging.getLogger(__name__)


async def async_setup(hass, config):
    """Register the module, data API and panels."""
    await async_check_version(hass, DOMAIN)
    code = Path(__file__).resolve().parent
    module = code / "ha-panel.js"
    digest = await hass.async_add_executor_job(lambda: sha256(module.read_bytes()).hexdigest())
    home = Home(hass)
    await home.serve_file("/ha_panel/ha-panel.js", module)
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
            home.report(section, [{"error": "Desired package could not be applied."}] if status.startswith("failed") else [], "desired")
    report_conflicts(home, await hass.async_add_executor_job(store.statuses))
    policy = EntityPolicy(hass, store)
    reconcilers = {
        REGISTRY_SECTION: RegistryPolicy(home, store, LOGGER),
        POLICY_SECTION: policy,
        HTTP_SECTION: HttpPolicy(hass, store, LOGGER),
        accounts.SECTION: accounts.AccountPolicy(hass, store, LOGGER, config[DOMAIN].get("credentials")),
        devices.SECTION: devices.DevicePolicy(hass, store, LOGGER, config[DOMAIN].get("credentials")),
    }
    reconcilers[integrations.SECTION] = integrations.IntegrationPolicy(hass, home, store, config[DOMAIN].get("credentials"), report.get(integrations.SECTION) == "applied")
    reconcilers.update({name: native_yaml.NativeYamlPolicy(hass, store, name, report.get(name) == "applied") for name in native})
    for reconciler in reconcilers.values():
        reconciler.register()
    home.serve(PanelApi(home, store, reconcilers).offers(policy.subscribe))
    home.serve(DistributionGateway(async_get_clientsession(hass), config[DOMAIN].get("n8n")).offers())
    title = config[DOMAIN]["title"]
    module_url = f"/ha_panel/ha-panel.js?v={digest}"

    async def publish(path, entry, **extra):
        settings = {DOMAIN: {"title": title, "entry": entry} | extra}
        await home.serve_page(module_url, Page(path, settings, title if entry is None else None, entry is not None))

    for path, entry in (("ha-panel-settings", "settings"), ("ha-panel-entity-manager", "entity-manager"), ("ha-panel-distribution", "distribution"), ("ha-panel-automations", "automations"), ("ha-panel-system-health", "system-health")):
        await publish(path, entry)
    await async_track_users(hass, config[DOMAIN]["users"], LOGGER, lambda users: publish("ha-panel", None, users=users))
    return True
