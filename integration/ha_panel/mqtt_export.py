"""Control-plane interface to the n8n data hub; n8n owns publication."""

import asyncio
from aiohttp import ClientError, ClientTimeout
from homeassistant.auth.permissions.const import POLICY_READ
from homeassistant.const import EVENT_HOMEASSISTANT_STARTED
from homeassistant.core import callback
from homeassistant.helpers import entity_registry
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.helpers.event import async_track_state_change_event

from .entity_reference import resolve_reference
from .store import InvalidData, POLICY_FILE, POLICY_SECTION, decode_policy


class MqttExport:
    def __init__(self, hass, store, settings):
        self.hass = hass
        self.store = store
        self.trigger_url = settings.get("trigger_url")
        self.status_url = settings.get("status_url")
        self.targets = {}
        self.intent = None
        self.unsubscribe = None
        self.lock = asyncio.Lock()
        self.notification_error = None
        self.pending = set()
        self.notification_task = None

    def register(self):
        for event in (EVENT_HOMEASSISTANT_STARTED, entity_registry.EVENT_ENTITY_REGISTRY_UPDATED):
            self.hass.bus.async_listen(event, self.reconcile)

    async def read_rules(self):
        content, _, _ = await self.hass.async_add_executor_job(
            self.store.read, POLICY_SECTION, POLICY_FILE
        )
        return [rule for rule in decode_policy(content) if rule.get("mqtt")]

    async def plan(self, user):
        registry = entity_registry.async_get(self.hass)
        output = []
        for rule in await self.read_rules():
            entity_id = resolve_reference(registry, rule["ref"])
            if entity_id and "entityId" in rule["ref"] and self.hass.states.get(entity_id) is None:
                entity_id = None
            visible = entity_id is not None and user.permissions.check_entity(entity_id, POLICY_READ)
            output.append({
                "ref": rule["ref"],
                "entityId": entity_id if visible else None,
                "mqtt": rule["mqtt"],
            })
        return output

    async def reconcile(self, _event=None):
        async with self.lock:
            try:
                rules = await self.read_rules()
            except InvalidData as error:
                self.notification_error = str(error)
                return
            registry = entity_registry.async_get(self.hass)
            targets = {}
            intent = []
            for rule in rules:
                entity_id = resolve_reference(registry, rule["ref"])
                mqtt = rule["mqtt"]
                intent.append((entity_id, rule))
                if entity_id and mqtt["enabled"] and mqtt["trigger"]["kind"] == "change":
                    targets[entity_id] = mqtt["attributeNames"]
            if targets != self.targets:
                if self.unsubscribe:
                    self.unsubscribe()
                    self.unsubscribe = None
                self.targets = targets
                if targets and self.trigger_url:
                    self.unsubscribe = async_track_state_change_event(
                        self.hass, list(targets), self.state_changed
                    )
            if intent != self.intent:
                self.intent = intent
                self.notify("*")

    @callback
    def state_changed(self, event):
        entity_id = event.data["entity_id"]
        old = event.data.get("old_state")
        new = event.data.get("new_state")
        attributes = self.targets.get(entity_id, [])
        if (old is None or new is None or old.state != new.state or
            any(old.attributes.get(key) != new.attributes.get(key) for key in attributes)):
            self.notify(entity_id)

    @callback
    def notify(self, entity_id):
        if not self.trigger_url:
            return
        self.pending.add(entity_id)
        if self.notification_task is None or self.notification_task.done():
            self.notification_task = self.hass.async_create_task(self.send_pending())

    async def send_pending(self):
        session = async_get_clientsession(self.hass)
        while self.pending:
            entities = sorted(self.pending)
            self.pending.clear()
            try:
                async with session.post(
                    self.trigger_url, json={"entities": entities},
                    timeout=ClientTimeout(total=10),
                ) as response:
                    response.raise_for_status()
                self.notification_error = None
            except (ClientError, TimeoutError):
                self.notification_error = "Could not notify the Data Hub. Its scheduled reconciliation will retry."

    async def status(self):
        if not self.status_url:
            return {"error": "Data Hub status URL is not configured.", "publications": []}
        try:
            session = async_get_clientsession(self.hass)
            async with session.get(self.status_url, timeout=ClientTimeout(total=10)) as response:
                response.raise_for_status()
                publications = await response.json()
            if not isinstance(publications, list):
                raise ValueError()
            return {"publications": publications, "error": self.notification_error}
        except (ClientError, TimeoutError, ValueError):
            return {"error": "Data Hub publication status is unavailable.", "publications": []}
