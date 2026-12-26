"""Register the HA Panel integration."""

from functools import partial
from hashlib import sha256
import json
import logging
from pathlib import Path

from homeassistant.helpers.aiohttp_client import async_get_clientsession

from . import entity_policy
from .api import PanelApi
from .conflicts import KeptCopies, described, report_conflicts
from .contract import credentials_file, desired_folder
from .controls import Controls
from .credentials import read_secret
from .distribution import DistributionGateway
from .features import connected
from .ha.config import CONFIG_SCHEMA  # noqa: F401 - Home Assistant reads it from here
from .ha.home import Home
from .ha.issues import DOMAIN
from .installed import mark_installed, start_anew
from .log_fields import with_fields
from .missing import Reminder
from .onboard import onboard
from .pause import accept, starts_paused
from .reconcile import reconcile
from .run import SavedSection, run
from .serving import Page
from .store import APPLIED_FILE, PanelStore, SectionResult
from .users import track_users
from .wanted import CREATED


class FieldLogger(logging.LoggerAdapter):
    def process(self, msg, kwargs):
        return with_fields(msg, kwargs.get("extra")), kwargs


LOGGER = FieldLogger(logging.getLogger(__name__))


async def async_setup(hass, config):
    """Register the module, data API and panels."""
    code = Path(__file__).resolve().parent
    module = code / "ha-panel.js"
    digest = await hass.async_add_executor_job(lambda: sha256(module.read_bytes()).hexdigest())
    timing, onboarding = await hass.async_add_executor_job(lambda: [json.loads((code / name).read_text()) for name in ("timing.json", "onboarding.json")])
    hass.data[DOMAIN] = timing
    home = Home(hass)
    await home.serve_file("/ha_panel/ha-panel.js", module)
    store = PanelStore(Path(hass.config.path(DOMAIN, "data")), connected(home))
    report = {}
    contract = config[DOMAIN].get("contract")
    credentials = credentials_file(contract) if contract else None
    if contract:
        try:
            report = await hass.async_add_executor_job(store.apply_desired, desired_folder(contract))
        except OSError as error:
            # The panel still starts with the stored configuration; the next startup retries.
            report = {APPLIED_FILE: SectionResult.failure(error)}
        for section, result in report.items():
            if result.failed:
                LOGGER.warning("Desired panel section not applied", extra={"section": section, "error": result.error})
            elif result.state == "applied":
                LOGGER.info("Desired panel section applied", extra={"section": section})
            home.report(section, [{"error": result.error}] if result.failed else [], "desired")
    await start_anew(home, store)
    release = await home.release()
    paused = await starts_paused(home, store, release)
    if paused:
        LOGGER.warning("Nothing is written to Home Assistant until an administrator accepts its release", extra={"release": release.series})
    complete = home.onboarded()
    owner, reason = await onboard(None if paused else contract, home, onboarding)
    if reason:
        LOGGER.warning("Onboarding not completed", extra={"error": reason})
    elif owner == CREATED or home.onboarded() != complete:
        LOGGER.info("Onboarding completed")
    pending = await hass.async_add_executor_job(reconcile, contract, store, owner)
    runner = run(pending, home, store, partial(read_secret, credentials), timing | {"paused": paused}, LOGGER)
    Reminder(runner, home, timing).start()
    home.report_release(release, paused, partial(accept, store, release, runner, LOGGER))
    home.fix_conflicts(KeptCopies(home, store, runner.actual))
    report_conflicts(home, await hass.async_add_executor_job(described, store))
    reconcilers = {section: SavedSection(runner, section) for section in runner.sections}
    home.serve(PanelApi(home, store, reconcilers, runner.actual, runner.left_out).offers(partial(runner.subscribe, entity_policy.status)))
    home.serve(Controls(home).offers())
    home.serve(DistributionGateway(partial(async_get_clientsession, hass), config[DOMAIN].get("n8n"), timing["n8n_timeout_seconds"]).offers())
    title = config[DOMAIN]["title"]
    module_url = f"/ha_panel/ha-panel.js?v={digest}"

    async def publish(path, entry, **extra):
        settings = {DOMAIN: {"title": title, "entry": entry} | extra}
        await home.serve_page(module_url, Page(path, settings, title if entry is None else None, entry is not None))

    for path, entry in (("ha-panel-settings", "settings"), ("ha-panel-entity-manager", "entity-manager"), ("ha-panel-distribution", "distribution"), ("ha-panel-automations", "automations"), ("ha-panel-system-health", "system-health")):
        await publish(path, entry)
    await mark_installed(home, store, LOGGER)
    await track_users(home, config[DOMAIN]["users"], LOGGER, lambda users: publish("ha-panel", None, users=users))
    return True
