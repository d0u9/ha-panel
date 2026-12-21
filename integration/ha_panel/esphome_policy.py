"""Connect administrator-declared ESPHome devices through HA's own config and options flows."""

import asyncio

from homeassistant.config_entries import EVENT_FLOW_DISCOVERED, SIGNAL_CONFIG_ENTRY_CHANGED, SOURCE_REAUTH, SOURCE_USER
from homeassistant.const import EVENT_HOMEASSISTANT_STARTED
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers.dispatcher import async_dispatcher_connect

from .credentials import read_credentials
from .issues import report_unapplied
from .store import ESPHOME_FILE, ESPHOME_SECTION, InvalidData, decode_esphome

DOMAIN = "esphome"
KEY = "noise_psk"
ALLOW = "allow_service_calls"
DONE = ("already_configured", "reauth_successful")


class EsphomePolicy:
    """HA discovers devices and asks for a new key itself; this answers its flows for declared devices."""

    def __init__(self, hass, store, logger, credentials):
        self.hass = hass
        self.store = store
        self.logger = logger
        self.credentials = credentials
        self.lock = asyncio.Lock()

    def register(self):
        for event in (EVENT_HOMEASSISTANT_STARTED, EVENT_FLOW_DISCOVERED):
            self.hass.bus.async_listen(event, self.reconcile)
        # Entry changes include a reauth request after the device refused its key.
        async_dispatcher_connect(self.hass, SIGNAL_CONFIG_ENTRY_CHANGED, self.entry_changed)

    async def entry_changed(self, _change, entry):
        if entry.domain == DOMAIN:
            await self.reconcile()

    async def reconcile(self, _event=None):
        async with self.lock:
            failures, missing = [], []
            try:
                content, _, _ = await self.hass.async_add_executor_job(self.store.read, ESPHOME_SECTION, ESPHOME_FILE)
                devices = decode_esphome(content)["devices"]
                keys = (await self.hass.async_add_executor_job(read_credentials, self.credentials)).get(DOMAIN, {})
            except (InvalidData, ValueError) as error:
                devices, failures = [], [{"error": str(error)}]
            for device in devices:
                try:
                    problem = await self.apply(device, keys.get(device["mac"]))
                except HomeAssistantError as error:
                    problem = str(error)
                if problem is None:
                    missing.append(device["mac"])
                elif problem:
                    failures.append({"mac": device["mac"], "error": problem})
            report_unapplied(self.hass, ESPHOME_SECTION, {"failures": failures, "missing": missing})

    async def apply(self, device, key):
        """Return "" once applied, None while HA has neither an entry nor a way to add one, else the problem."""
        flows = self.hass.config_entries.flow
        answers = {"discovery_confirm": {}, "user": {"host": device.get("host"), "port": device.get("port", 6053)}}
        if key is not None:
            answers |= {"encryption_key": {KEY: key}, "reauth_confirm": {KEY: key}}
        entry = self.hass.config_entries.async_entry_for_domain_unique_id(DOMAIN, device["mac"])
        if entry is not None:
            for flow in flows.async_progress_by_handler(DOMAIN, match_context={"source": SOURCE_REAUTH, "entry_id": entry.entry_id}):
                problem = await self.drive(flow, answers, own=False)
                if problem:
                    return problem
            return await self.set_actions(entry, device.get("allow_actions", False))
        discovered = flows.async_progress_by_handler(DOMAIN, match_context={"unique_id": device["mac"]})
        if discovered:
            return await self.drive(discovered[0], answers, own=False)
        if not device.get("host"):
            return None
        return await self.drive(await flows.async_init(DOMAIN, context={"source": SOURCE_USER}), answers, own=True)

    async def drive(self, result, answers, own):
        """Answer each form step once; a flow this started and could not finish is dropped, HA's own is left."""
        flows = self.hass.config_entries.flow
        answered = set()
        while result["type"] == "form" and result["step_id"] in answers and result["step_id"] not in answered:
            answered.add(result["step_id"])
            result = await flows.async_configure(result["flow_id"], answers[result["step_id"]])
        if result["type"] == "form":
            if own:
                flows.async_abort(result["flow_id"])
            return f"Stopped at {result['step_id']}: {result.get('errors') or 'no answer'}"
        if result["type"] == "abort" and result["reason"] not in DONE:
            return f"Aborted: {result['reason']}"
        return ""

    async def set_actions(self, entry, wanted):
        """Whether the device may call HA actions, set through the options form; its other options keep their values."""
        options = self.hass.config_entries.options
        result = await options.async_init(entry.entry_id)
        values = {str(key): key.default() for key in result["data_schema"].schema}
        if values.get(ALLOW) == wanted:
            options.async_abort(result["flow_id"])
            return ""
        if ALLOW not in values:
            options.async_abort(result["flow_id"])
            return f"Options have no {ALLOW}."
        result = await options.async_configure(result["flow_id"], {**values, ALLOW: wanted})
        if result["type"] != "create_entry":
            return f"Options not saved: {result.get('reason')}"
        self.logger.info("ESPHome device actions set", extra={"mac": entry.unique_id, "allow": wanted})
        return ""
