"""Entity settings in Home Assistant's entity registry."""

from homeassistant.helpers import area_registry, device_registry, entity_registry, label_registry

from ..wanted import WAITING, EntitySetting, Outcome
from .kind import Kind, on_events

# How each stored value reads in the registry; other fields are the same in both.
VALUES = {
    "labels": set,
    "disabled_by": lambda value: value and entity_registry.RegistryEntryDisabler(value),
    "hidden_by": lambda value: value and entity_registry.RegistryEntryHider(value),
}


def by_device(hass, registry, ref):
    """Find the entity a reference names by its device, as in "example-phone/battery_level".

    That stands for a unique ID that starts with a secret of its config entry: a phone's sensors have its webhook
    ID there, another one each time the app registers. Entities of an earlier registration are not meant.
    """
    device, slash, name = ref["uniqueId"].rpartition("/")
    if not slash:
        return None
    for known in device_registry.async_get(hass).async_get_devices(identifiers={(ref["platform"], device)}):
        for entry in entity_registry.async_entries_for_device(registry, known.id, include_disabled_entities=True):
            secret, _, rest = entry.unique_id.partition("_")
            owner = hass.config_entries.async_get_entry(entry.config_entry_id)
            if (entry.domain, entry.platform, rest) == (ref["domain"], ref["platform"], name) and owner and secret in owner.data.values():
                return entry.entity_id
    return None


def find(hass, setting):
    """Return the registry, the entity's entry or None, and the setting's name there."""
    registry, ref = entity_registry.async_get(hass), setting.ref
    entity_id = registry.async_get_entity_id(ref["domain"], ref["platform"], ref["uniqueId"]) or by_device(hass, registry, ref)
    # Home Assistant takes a new entity ID under another name than it shows it.
    shown = "entity_id" if setting.field == "new_entity_id" else setting.field
    return registry, entity_id and registry.async_get(entity_id), shown


async def ensure_setting(hass, setting):
    registry, entry, shown = find(hass, setting)
    if entry is None:
        return Outcome(WAITING, "Entity is missing.")
    value = VALUES.get(setting.field, lambda same: same)(setting.value)
    check_target(hass, setting.field, value)
    if getattr(entry, shown) != value:
        entry = registry.async_update_entity(entry.entity_id, **{setting.field: value})
        if getattr(entry, shown) != value:
            raise ValueError("Home Assistant did not apply the requested setting.")
    return None


async def look_setting(hass, setting):
    _, entry, shown = find(hass, setting)
    if entry is None:
        return setting._replace(value=None, known=False)
    value = getattr(entry, shown)
    return setting._replace(value=sorted(value) if setting.field == "labels" else value and str(value))


async def drop_setting(hass, setting):
    """Give the setting back to its default. An entity ID stays: others refer to it, and no default is recorded."""
    registry, entry, _ = find(hass, setting)
    if entry is not None and setting.field != "new_entity_id":
        registry.async_update_entity(entry.entity_id, **{setting.field: set() if setting.field == "labels" else None})


def check_target(hass, field, value):
    if field == "labels" and label_registry.async_get_missing_label_ids(hass, value):
        raise ValueError("Label is missing.")
    if field == "area_id" and value is not None and area_registry.async_get(hass).async_get_area(value) is None:
        raise ValueError("Area is missing.")


KINDS = {EntitySetting: Kind(on_events(entity_registry.EVENT_ENTITY_REGISTRY_UPDATED), ensure_setting, look=look_setting, drop=drop_setting,
                            after_onboarding=True)}
