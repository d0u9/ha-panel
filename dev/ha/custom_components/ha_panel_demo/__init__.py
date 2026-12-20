"""Invented registry records for Dev HA, with no protocol connections."""

import json
from pathlib import Path

from homeassistant.config_entries import SOURCE_IMPORT
from homeassistant.core import callback
from homeassistant.helpers import device_registry, entity_registry

DOMAIN = "ha_panel_demo"


def load_devices():
    return json.loads(Path(__file__).with_name("devices.json").read_text())


async def async_setup(hass, config):
    if not hass.config_entries.async_entries(DOMAIN):
        hass.async_create_task(hass.config_entries.flow.async_init(
            DOMAIN, context={"source": SOURCE_IMPORT}, data={}
        ))
    return True


def register_device(hass, config_entry, fixture):
    devices = device_registry.async_get(hass)
    entities = entity_registry.async_get(hass)
    platform = fixture["platform"]
    device = devices.async_get_or_create(
        config_entry_id=config_entry.entry_id,
        identifiers={(platform, f"ha-panel-demo-{fixture['id']}")},
        name=fixture["name"],
        manufacturer="HA Panel Dev",
        model="Simulated device",
    )
    for entity in fixture["entities"]:
        unique_id = f"ha-panel-demo-{fixture['id']}-{entity['id']}"
        attributes = entity["attributes"]
        reference = (entity["domain"], platform, unique_id)
        entities.async_get_or_create(
            *reference,
            config_entry=config_entry,
            device_id=device.id,
            original_name=entity["name"],
            original_device_class=attributes.get("device_class"),
            unit_of_measurement=attributes.get("unit_of_measurement"),
            suggested_object_id=f"simulated_{platform}_{fixture['id']}_{entity['id']}".replace("-", "_"),
        )
        yield reference, entity


async def async_setup_entry(hass, entry):
    fixtures = await hass.async_add_executor_job(load_devices)
    sources = dict(
        item for fixture in fixtures for item in register_device(hass, entry, fixture)
    )
    registry = entity_registry.async_get(hass)
    active = set()

    @callback
    def refresh(_event=None):
        current = set()
        for reference, fixture in sources.items():
            entity_id = registry.async_get_entity_id(*reference)
            entity = registry.async_get(entity_id) if entity_id else None
            if entity is None or entity.disabled_by is not None:
                continue
            current.add(entity_id)
            attributes = {**fixture["attributes"], "friendly_name": entity.name or fixture["name"]}
            if entity.icon:
                attributes["icon"] = entity.icon
            hass.states.async_set(entity_id, fixture["state"], attributes)
        for entity_id in active - current:
            hass.states.async_remove(entity_id)
        active.clear()
        active.update(current)

    @callback
    def clear():
        for entity_id in active:
            hass.states.async_remove(entity_id)

    refresh()
    entry.async_on_unload(hass.bus.async_listen(entity_registry.EVENT_ENTITY_REGISTRY_UPDATED, refresh))
    entry.async_on_unload(clear)
    return True


async def async_unload_entry(hass, entry):
    return True
