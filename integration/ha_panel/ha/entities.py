"""Entity settings in Home Assistant's entity registry."""

from homeassistant.helpers import area_registry, device_registry, entity_registry, label_registry

from ..wanted import WAITING, EntitySetting, Outcome, starts_with_secret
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


def reference(hass, registry, entry):
    """Return a reference that finds the entity in another home too, or None when there is none."""
    ref = {"domain": entry.domain, "platform": entry.platform, "uniqueId": entry.unique_id}
    if not isinstance(entry.unique_id, str) or not entry.unique_id:
        # Home Assistant only warns of such an integration.
        return None
    if entry.config_entry_id and entry.config_entry_id in entry.unique_id:
        # Another home has another config entry ID.
        return None
    if not starts_with_secret(entry.unique_id):
        return ref
    device = device_registry.async_get(hass).async_get(entry.device_id)
    names = [identifier[1] for identifier in device.identifiers] if device else []
    if len(names) != 1:
        return None
    name, = names
    ref["uniqueId"] = f"{name}/{entry.unique_id.partition('_')[2]}"
    return ref if by_device(hass, registry, ref) == entry.entity_id else None


def entity_ids(hass, entries):
    registry = entity_registry.async_get(hass)
    return [EntitySetting(ref, "new_entity_id", entry.entity_id) for entry in entries if (ref := reference(hass, registry, entry))]


def of_device(hass, device_id):
    return entity_ids(hass, entity_registry.async_entries_for_device(entity_registry.async_get(hass), device_id, include_disabled_entities=True))


def of_connection(hass, entry_id):
    return entity_ids(hass, entity_registry.async_entries_for_config_entry(entity_registry.async_get(hass), entry_id))


def with_label(hass, label_id):
    """Return the labels of each entity that has this one, disabled entities included."""
    registry = entity_registry.async_get(hass)
    return [EntitySetting(ref, "labels", sorted(entry.labels)) for entry in entity_registry.async_entries_for_label(registry, label_id)
            if (ref := reference(hass, registry, entry))]


async def own_entity_id(hass, setting):
    """As the setting's own reference has it."""
    _, entry, _ = find(hass, setting)
    return [EntitySetting(setting.ref, "new_entity_id", entry.entity_id)] if entry else []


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
                            belongings=own_entity_id, after_onboarding=True)}
