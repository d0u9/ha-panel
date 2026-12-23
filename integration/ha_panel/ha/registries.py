"""Areas, labels and devices in Home Assistant's registries."""

from functools import partial

from homeassistant.helpers import area_registry, device_registry, label_registry

from ..wanted import APPLIED, FAILED, WAITING, Area, Device, Label, Outcome
from .kind import Kind, on_events

DEVICE_FIELDS = {"name": "name_by_user", "area_id": "area_id"}


def areas(hass):
    registry = area_registry.async_get(hass)
    return registry, registry.async_get_area, "id"


def labels(hass):
    registry = label_registry.async_get(hass)
    return registry, registry.async_get_label, "label_id"


async def ensure_named(entries, hass, wanted):
    """Create the entry under its ID, then give it its name; HA derives an ID from the creating name."""
    registry, get, id_field = entries(hass)
    current, fields = get(wanted.id), wanted.fields
    if current is None:
        fields = None
        current = registry.async_create(wanted.id)
        if getattr(current, id_field) != wanted.id:
            raise ValueError(f"Home Assistant created {getattr(current, id_field)}.")
    changed = {field: getattr(wanted, field) for field in ("name", "icon")
               if (fields is None or field in fields) and getattr(current, field) != getattr(wanted, field)}
    if changed:
        registry.async_update(wanted.id, **changed)


async def look_named(entries, hass, wanted):
    _, get, _ = entries(hass)
    current = get(wanted.id)
    return current and type(wanted)(wanted.id, current.name, current.icon)


async def drop_named(entries, hass, wanted):
    registry, get, _ = entries(hass)
    if get(wanted.id) is None:
        return None
    registry.async_delete(wanted.id)
    return Outcome(APPLIED, change="deleted")


def named(event, entries):
    return Kind(on_events(event), partial(ensure_named, entries), look=partial(look_named, entries), drop=partial(drop_named, entries),
                after_onboarding=True)


async def ensure_device(hass, device):
    registry = device_registry.async_get(hass)
    matches = find_devices(hass, registry, device.ref)
    if not matches:
        return Outcome(WAITING, "Device is missing.")
    if len(matches) > 1:
        # Several integrations can report the same identifier or connection; never guess which one.
        return Outcome(FAILED, f"Matches {len(matches)} devices")
    (entry, update), = matches
    wanted = {DEVICE_FIELDS[field]: value for field, value in device.settings.items()}
    area = wanted.get("area_id")
    if area and area_registry.async_get(hass).async_get_area(area) is None:
        return Outcome(FAILED, "Area is missing.")
    if any(getattr(entry, field) != value for field, value in wanted.items()):
        update(entry.id, **wanted)
    return None


async def look_device(hass, device):
    """Without exactly one match nothing is known of the device."""
    matches = find_devices(hass, device_registry.async_get(hass), device.ref)
    if len(matches) != 1:
        return Device(device.ref, {})
    (entry, _), = matches
    return Device(device.ref, {field: getattr(entry, name) for field, name in DEVICE_FIELDS.items()})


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
    Label: named(label_registry.EVENT_LABEL_REGISTRY_UPDATED, labels),
    Device: Kind(on_events(device_registry.EVENT_DEVICE_REGISTRY_UPDATED), ensure_device, look=look_device, drop=drop_device, after_onboarding=True),
}
