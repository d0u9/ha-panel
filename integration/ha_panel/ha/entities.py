"""Entity settings in Home Assistant's entity registry."""

from homeassistant.helpers import area_registry, entity_registry, label_registry

from ..wanted import WAITING, EntitySetting, Outcome
from .kind import Kind, on_events

# How each stored value reads in the registry; other fields are the same in both.
VALUES = {
    "labels": set,
    "disabled_by": lambda value: value and entity_registry.RegistryEntryDisabler(value),
    "hidden_by": lambda value: value and entity_registry.RegistryEntryHider(value),
}


async def ensure_setting(hass, setting):
    registry = entity_registry.async_get(hass)
    entity_id = registry.async_get_entity_id(setting.ref["domain"], setting.ref["platform"], setting.ref["uniqueId"])
    if entity_id is None:
        return Outcome(WAITING, "Entity is missing.")
    value = VALUES.get(setting.field, lambda same: same)(setting.value)
    check_target(hass, setting.field, value)
    # Home Assistant takes a new entity ID under another name than it shows it.
    shown = "entity_id" if setting.field == "new_entity_id" else setting.field
    if getattr(registry.async_get(entity_id), shown) != value:
        entry = registry.async_update_entity(entity_id, **{setting.field: value})
        if getattr(entry, shown) != value:
            raise ValueError("Home Assistant did not apply the requested setting.")
    return None


def check_target(hass, field, value):
    if field == "labels" and label_registry.async_get_missing_label_ids(hass, value):
        raise ValueError("Label is missing.")
    if field == "area_id" and value is not None and area_registry.async_get(hass).async_get_area(value) is None:
        raise ValueError("Area is missing.")


KINDS = {EntitySetting: Kind(on_events(entity_registry.EVENT_ENTITY_REGISTRY_UPDATED), ensure_setting)}
