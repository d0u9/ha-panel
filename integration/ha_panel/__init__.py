"""Register the HA Panel integration."""

from hashlib import sha256
import json
import logging
from pathlib import Path

from homeassistant.helpers.aiohttp_client import async_get_clientsession

from . import accounts, devices, entity_policy, environment, http_policy, integrations, native_yaml, registry_policy
from .api import PanelApi
from .conflicts import report_conflicts
from .distribution import DistributionGateway
from .ha.config import CONFIG_SCHEMA  # noqa: F401 - Home Assistant reads it from here
from .ha.home import Home
from .ha.issues import DOMAIN
from .serving import Page
from .store import APPLIED_FILE, PanelStore, SectionResult
from .users import track_users

LOGGER = logging.getLogger(__name__)


async def async_setup(hass, config):
    """Register the module, data API and panels."""
    code = Path(__file__).resolve().parent
    module = code / "ha-panel.js"
    digest = await hass.async_add_executor_job(lambda: sha256(module.read_bytes()).hexdigest())
    timing = await hass.async_add_executor_job(lambda: json.loads((code / "timing.json").read_text()))
    retry_seconds = timing["retry_seconds"]
    home = Home(hass)
    await home.check_release()
    await home.serve_file("/ha_panel/ha-panel.js", module)
    native = native_yaml.sections(home)
    static = (environment, entity_policy, registry_policy, http_policy, accounts)
    sections = {module.SECTION: module.DEFINITION for module in static} | {
        devices.SECTION: devices.definition(home), integrations.SECTION: integrations.definition(home)} | native
    store = PanelStore(Path(hass.config.path(DOMAIN, "data")), sections)
    report = {}
    desired = config[DOMAIN].get("desired")
    if desired:
        try:
            report = await hass.async_add_executor_job(store.apply_desired, desired)
        except OSError as error:
            # The panel still starts with the stored configuration; the next startup retries.
            report = {APPLIED_FILE: SectionResult.failure(error)}
        for section, result in report.items():
            if result.failed:
                LOGGER.warning("Desired panel section not applied", extra={"section": section, "error": result.error})
            elif result.state == "applied":
                LOGGER.info("Desired panel section applied", extra={"section": section})
            home.report(section, [{"error": "Desired package could not be applied."}] if result.failed else [], "desired")
    report_conflicts(home, await hass.async_add_executor_job(store.statuses))
    policy = entity_policy.EntityPolicy(home, store)
    reconcilers = {
        registry_policy.SECTION: registry_policy.RegistryPolicy(home, store, LOGGER),
        entity_policy.SECTION: policy,
        http_policy.SECTION: http_policy.HttpPolicy(home, store, LOGGER),
        accounts.SECTION: accounts.AccountPolicy(home, store, LOGGER, config[DOMAIN].get("credentials")),
        devices.SECTION: devices.DevicePolicy(home, store, LOGGER, config[DOMAIN].get("credentials"), retry_seconds),
    }
    reconcilers[integrations.SECTION] = integrations.IntegrationPolicy(home, store, LOGGER, config[DOMAIN].get("credentials"), report.get(integrations.SECTION) == SectionResult("applied"), retry_seconds)
    reconcilers.update({name: native_yaml.NativeYamlPolicy(home, store, name, retry_seconds) for name in native})
    for reconciler in reconcilers.values():
        reconciler.register()
    home.serve(PanelApi(home, store, reconcilers).offers(policy.subscribe))
    home.serve(DistributionGateway(async_get_clientsession(hass), config[DOMAIN].get("n8n"), timing["n8n_timeout_seconds"]).offers())
    title = config[DOMAIN]["title"]
    module_url = f"/ha_panel/ha-panel.js?v={digest}"

    async def publish(path, entry, **extra):
        settings = {DOMAIN: {"title": title, "entry": entry} | extra}
        await home.serve_page(module_url, Page(path, settings, title if entry is None else None, entry is not None))

    for path, entry in (("ha-panel-settings", "settings"), ("ha-panel-entity-manager", "entity-manager"), ("ha-panel-distribution", "distribution"), ("ha-panel-automations", "automations"), ("ha-panel-system-health", "system-health")):
        await publish(path, entry)
    await track_users(home, config[DOMAIN]["users"], LOGGER, lambda users: publish("ha-panel", None, users=users))
    return True
