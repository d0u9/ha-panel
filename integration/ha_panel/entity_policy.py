"""Apply administrator-authored entity settings to the current HA registry."""

import asyncio

from homeassistant.const import EVENT_HOMEASSISTANT_STARTED
from homeassistant.helpers import area_registry, entity_registry, label_registry
from homeassistant.exceptions import HomeAssistantError

from .entity_reference import resolve_reference
from .ha.issues import report_unapplied
from .store import InvalidData, POLICY_FILE, POLICY_SECTION, decode_policy


class EntityPolicy:
    def __init__(self, hass, store):
        self.hass = hass
        self.store = store
        self.lock = asyncio.Lock()
        self.status = {"failures": [], "missing": []}
        self.listeners = set()

    def register(self):
        for event in (
            EVENT_HOMEASSISTANT_STARTED,
            entity_registry.EVENT_ENTITY_REGISTRY_UPDATED,
            area_registry.EVENT_AREA_REGISTRY_UPDATED,
            label_registry.EVENT_LABEL_REGISTRY_UPDATED,
        ):
            self.hass.bus.async_listen(event, self.reconcile)

    async def reconcile(self, _event=None):
        async with self.lock:
            content, _, _ = await self.hass.async_add_executor_job(
                self.store.read, POLICY_SECTION, POLICY_FILE
            )
            try:
                rules = decode_policy(content)
            except InvalidData as error:
                self.publish({"failures": [], "missing": [], "error": str(error)})
                return
            registry = entity_registry.async_get(self.hass)
            failures, missing = [], []
            for rule in rules:
                ref = rule["ref"]
                settings = rule.get("settings", {})
                if not settings:
                    continue
                entity_id = resolve_reference(registry, ref)
                if entity_id is None:
                    missing.append(ref)
                    continue
                errors = self.apply(registry, entity_id, settings)
                if errors:
                    failures.append({"ref": ref, "errors": errors})
            self.publish({"failures": failures, "missing": missing})

    def publish(self, status):
        # Every run reports: an issue stored by an earlier HA run clears on the first clean run.
        report_unapplied(self.hass, POLICY_SECTION, status)
        if status == self.status:
            return
        self.status = status
        for listener in tuple(self.listeners):
            listener(status)

    def subscribe(self, listener):
        self.listeners.add(listener)
        listener(self.status)
        return lambda: self.listeners.discard(listener)

    def apply(self, registry, entity_id, settings):
        errors = {}
        for field, value in settings.items():
            entry = registry.async_get(entity_id)
            try:
                if field == "labels":
                    value = set(value)
                    if label_registry.async_get_missing_label_ids(self.hass, value):
                        raise ValueError("Label is missing.")
                elif field == "area_id" and value is not None:
                    if area_registry.async_get(self.hass).async_get_area(value) is None:
                        raise ValueError("Area is missing.")
                elif field == "disabled_by" and value is not None:
                    value = entity_registry.RegistryEntryDisabler(value)
                elif field == "hidden_by" and value is not None:
                    value = entity_registry.RegistryEntryHider(value)
                current = entry.entity_id if field == "new_entity_id" else getattr(entry, field)
                if current != value:
                    entry = registry.async_update_entity(entity_id, **{field: value})
                    entity_id = entry.entity_id
                    actual = entry.entity_id if field == "new_entity_id" else getattr(entry, field)
                    if actual != value:
                        raise ValueError("Home Assistant did not apply the requested setting.")
            except (ValueError, HomeAssistantError) as error:
                errors[field] = str(error)
        return errors
