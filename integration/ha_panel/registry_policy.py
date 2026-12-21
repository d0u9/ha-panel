"""Apply administrator-authored areas, labels and device placement to HA's registries."""

import asyncio

from homeassistant.const import EVENT_HOMEASSISTANT_STARTED
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers import area_registry, device_registry, label_registry

from .issues import report_unapplied
from .store import InvalidData, REGISTRY_FILE, REGISTRY_SECTION, decode_registry


class RegistryPolicy:
    def __init__(self, hass, store, logger):
        self.hass = hass
        self.store = store
        self.logger = logger
        self.lock = asyncio.Lock()
        self.status = {"failures": [], "missing": []}

    def register(self):
        for event in (
            EVENT_HOMEASSISTANT_STARTED,
            device_registry.EVENT_DEVICE_REGISTRY_UPDATED,
            area_registry.EVENT_AREA_REGISTRY_UPDATED,
            label_registry.EVENT_LABEL_REGISTRY_UPDATED,
        ):
            self.hass.bus.async_listen(event, self.reconcile)

    async def reconcile(self, _event=None):
        async with self.lock:
            content, _, _ = await self.hass.async_add_executor_job(self.store.read, REGISTRY_SECTION, REGISTRY_FILE)
            try:
                document = decode_registry(content)
            except InvalidData as error:
                self.report({"failures": [{"error": str(error)}], "missing": []})
                return
            failures = [
                *self.apply_named(area_registry.async_get(self.hass), "area", "id", document["areas"]),
                *self.apply_named(label_registry.async_get(self.hass), "label", "label_id", document["labels"]),
            ]
            missing = []
            devices = device_registry.async_get(self.hass)
            for device in document["devices"]:
                (kind, pair), = device["ref"].items()
                matches = devices.async_get_devices(**{kind + "s": {tuple(pair)}})
                if not matches:
                    missing.append(device["ref"])
                    continue
                if len(matches) > 1:
                    # Several integrations can report the same identifier or connection; never guess which one.
                    failures.append({"device": device["ref"], "error": f"Matches {len(matches)} devices"})
                    continue
                entry = matches[0]
                failures.extend(self.apply_device(devices, entry, device))
            self.report({"failures": failures, "missing": missing})

    def apply_named(self, registry, kind, id_field, entries):
        """Create each entry under its ID, then give it its name; HA derives an ID from the creating name."""
        failures = []
        for key, entry in entries.items():
            wanted = {"name": entry["name"], "icon": entry.get("icon")}
            try:
                current = getattr(registry, f"async_get_{kind}")(key)
                if current is None:
                    current = registry.async_create(key)
                    if getattr(current, id_field) != key:
                        raise ValueError(f"Home Assistant created {getattr(current, id_field)}.")
                if any(getattr(current, field) != value for field, value in wanted.items()):
                    registry.async_update(key, **wanted)
            except (ValueError, HomeAssistantError) as error:
                failures.append({kind: key, "error": str(error)})
        return failures

    def apply_device(self, devices, entry, device):
        wanted = {field: device[target] for field, target in (("name_by_user", "name"), ("area_id", "area_id")) if target in device}
        if wanted.get("area_id") and area_registry.async_get(self.hass).async_get_area(wanted["area_id"]) is None:
            return [{"device": device["ref"], "error": "Area is missing."}]
        if all(getattr(entry, field) == value for field, value in wanted.items()):
            return []
        try:
            devices.async_update_device(entry.id, **wanted)
        except (ValueError, HomeAssistantError) as error:
            return [{"device": device["ref"], "error": str(error)}]
        return []

    def report(self, status):
        # Every run reports: an issue stored by an earlier HA run clears on the first clean run.
        report_unapplied(self.hass, REGISTRY_SECTION, status)
        if status == self.status:
            return
        self.status = status
        if status["failures"]:
            self.logger.warning("Registry configuration not fully applied", extra=status)
        elif status["missing"]:
            self.logger.info("Registry configuration waits for objects HA does not have yet", extra=status)
        else:
            self.logger.info("Registry configuration applied")
