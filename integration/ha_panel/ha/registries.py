"""Areas, labels and devices in Home Assistant's registries."""

from functools import partial

from homeassistant.helpers import area_registry, device_registry, label_registry

from ..wanted import APPLIED, FAILED, WAITING, Area, Device, Label, Outcome
from .entities import of_device, with_label
from .kind import Kind, on_events

DEVICE_FIELDS = {"name": "name_by_user", "area_id": "area_id", "labels": "labels"}


def areas(hass):
    registry = area_registry.async_get(hass)
    return registry, registry.async_get_area, registry.async_get_area_by_name, "id"


def labels(hass):
    registry = label_registry.async_get(hass)
    return registry, registry.async_get_label, registry.async_get_label_by_name, "label_id"


def create_named(entries, hass, wanted):
    """Create the entry under its ID; HA derives an ID from the creating name, so it has its ID for a name first."""
    registry, _, by_name, id_field = entries(hass)
    holder = by_name(wanted.id)
    held, name = holder and getattr(holder, id_field), holder and holder.name
    if holder and by_name(wanted.name):
        raise ValueError(f"The name {wanted.name} is already in use.")
    if holder:
        # Another entry is called like this ID, as after two rooms changed names: it gives the name up for the moment.
        registry.async_update(held, name=f"{name}_moving")
    try:
        created = getattr(registry.async_create(wanted.id), id_field)
        if created != wanted.id:
            registry.async_delete(created)
            raise ValueError(f"Home Assistant created {created}.")
        if holder:
            registry.async_update(wanted.id, name=wanted.name)
    finally:
        if holder:
            registry.async_update(held, name=name)


async def ensure_named(entries, hass, wanted):
    """Create the entry if it is missing, then set what is declared."""
    registry, get, _, _ = entries(hass)
    fields = wanted.fields
    if get(wanted.id) is None:
        fields = None
        create_named(entries, hass, wanted)
    current = get(wanted.id)
    changed = {field: getattr(wanted, field) for field in set(wanted._fields) - {"id", "fields"}
               if (fields is None or field in fields) and getattr(current, field) != getattr(wanted, field)}
    if changed:
        registry.async_update(wanted.id, **changed)


def as_wanted(kind, key, entry):
    """Return an entry of the home as an object of this kind."""
    return kind(key, **{field: getattr(entry, field) for field in set(kind._fields) - {"id", "fields"}})


async def look_named(entries, hass, wanted):
    _, get, _, _ = entries(hass)
    current = get(wanted.id)
    return current and as_wanted(type(wanted), wanted.id, current)


async def drop_named(entries, hass, wanted):
    registry, get, _, _ = entries(hass)
    if get(wanted.id) is None:
        return None
    registry.async_delete(wanted.id)
    return Outcome(APPLIED, change="deleted")


async def read_labels(hass):
    registry, _, _, id_field = labels(hass)
    return [as_wanted(Label, getattr(entry, id_field), entry) for entry in registry.async_list_labels()]


def named(event, entries, read=None, belongings=None):
    return Kind(on_events(event), partial(ensure_named, entries), look=partial(look_named, entries), drop=partial(drop_named, entries),
                read=read, belongings=belongings, after_onboarding=True)


async def ensure_device(hass, device):
    registry = device_registry.async_get(hass)
    matches = find_devices(hass, registry, device.ref)
    if not matches:
        return Outcome(WAITING, "Device is missing.")
    if len(matches) > 1:
        # Several integrations can report the same identifier or connection; never guess which one.
        return Outcome(FAILED, f"Matches {len(matches)} devices")
    (entry, update), = matches
    wanted = {DEVICE_FIELDS[field]: set(value or ()) if field == "labels" else value for field, value in device.settings.items()}
    area = wanted.get("area_id")
    if area and area_registry.async_get(hass).async_get_area(area) is None:
        # Nothing of the device is set until all of it can be: a part would be set again at every attempt, over an edit made since.
        return Outcome(FAILED, "Area is missing.")
    if label_registry.async_get_missing_label_ids(hass, wanted.get("labels", ())):
        return Outcome(FAILED, "Label is missing.")
    if any(getattr(entry, field) != value for field, value in wanted.items()):
        update(entry.id, **wanted)
    return None


async def look_device(hass, device):
    """Without exactly one match nothing is known of the device."""
    matches = find_devices(hass, device_registry.async_get(hass), device.ref)
    if len(matches) != 1:
        return Device(device.ref, {})
    (entry, _), = matches
    return Device(device.ref, settings_of(entry))


def settings_of(entry):
    settings = {field: getattr(entry, name) for field, name in DEVICE_FIELDS.items()}
    return settings | {"labels": sorted(settings["labels"]) or None}


async def labelled(hass, label):
    """Return the devices and entities that have the label, each with its labels only: nobody declared its name or area."""
    registry = device_registry.async_get(hass)
    found = [(entry, references(hass, registry, entry)) for entry in device_registry.async_entries_for_label(registry, label.id)]
    devices = [Device(refs[0], {"labels": settings_of(entry)["labels"]}, tuple(refs[1:])) for entry, refs in found if refs]
    return devices + with_label(hass, label.id)


async def device_references(hass, device_ids):
    """Return {device ID: the references a declaration can name it by}, the preferred one first, of the devices the home has."""
    registry = device_registry.async_get(hass)
    return {device_id: references(hass, registry, entry) for device_id in device_ids if (entry := registry.async_get(device_id))}


def references(hass, registry, entry):
    """Return the references that find this device and no other, in another home too."""
    pairs = [("identifier", pair) for pair in sorted(entry.identifiers, key=str)] + [("connection", pair) for pair in sorted(getattr(entry, "connections", ()), key=str)]
    # Another home has another config entry ID. A child device has no connections.
    own = {config_entry.entry_id for config_entry in hass.config_entries.async_entries()}
    refs = [{kind: list(pair)} for kind, pair in pairs
            if len(pair) == 2 and all(isinstance(part, str) and part for part in pair) and not any(entry_id in pair[1] for entry_id in own)]
    return [ref for ref in refs if [found.id for found, _ in find_devices(hass, registry, ref)] == [entry.id]]


async def entities_of_device(hass, device):
    matches = find_devices(hass, device_registry.async_get(hass), device.ref)
    return of_device(hass, matches[0][0].id) if len(matches) == 1 else []


async def drop_device(hass, device):
    """Give the declared settings back to Home Assistant's defaults; the device itself stays."""
    if not find_devices(hass, device_registry.async_get(hass), device.ref):
        return None
    return await ensure_device(hass, Device(device.ref, dict.fromkeys(device.settings)))


def find_devices(hass, registry, ref):
    """Return each matching device with its update function; HA keeps child devices apart from main ones."""
    (kind, pair), = ref.items()
    key = tuple(pair)
    found = [(entry, registry.async_update_device) for entry in registry.async_get_devices(**{kind + "s": {key}})]
    if kind == "identifier":
        # Child devices have no connections.
        children = (registry.async_get_child_device_by_identifier(key, entry.entry_id) for entry in hass.config_entries.async_entries())
        found += [(child, registry.async_update_child_device) for child in children if child is not None]
    return found


KINDS = {
    Area: named(area_registry.EVENT_AREA_REGISTRY_UPDATED, areas),
    Label: named(label_registry.EVENT_LABEL_REGISTRY_UPDATED, labels, read_labels, labelled),
    Device: Kind(on_events(device_registry.EVENT_DEVICE_REGISTRY_UPDATED), ensure_device, look=look_device, drop=drop_device,
                 belongings=entities_of_device, after_onboarding=True),
}
