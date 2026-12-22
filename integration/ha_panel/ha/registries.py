"""Areas, labels and devices in Home Assistant's registries."""

from typing import Callable, NamedTuple

from homeassistant.helpers import area_registry, device_registry, label_registry

from ..wanted import FAILED, WAITING, Area, Device, Label, Outcome

DEVICE_FIELDS = {"name": "name_by_user", "area_id": "area_id"}


class Kind(NamedTuple):
    event: str
    # Returns an Outcome when the object is not applied; may raise ValueError or HomeAssistantError.
    ensure: Callable


def ensure_area(hass, area):
    registry = area_registry.async_get(hass)
    ensure_named(registry, registry.async_get_area, "id", area)


def ensure_label(hass, label):
    registry = label_registry.async_get(hass)
    ensure_named(registry, registry.async_get_label, "label_id", label)


def ensure_named(registry, get, id_field, wanted):
    """Create the entry under its ID, then give it its name; HA derives an ID from the creating name."""
    current = get(wanted.id)
    if current is None:
        current = registry.async_create(wanted.id)
        if getattr(current, id_field) != wanted.id:
            raise ValueError(f"Home Assistant created {getattr(current, id_field)}.")
    if (current.name, current.icon) != (wanted.name, wanted.icon):
        registry.async_update(wanted.id, name=wanted.name, icon=wanted.icon)


def ensure_device(hass, device):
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
    Area: Kind(area_registry.EVENT_AREA_REGISTRY_UPDATED, ensure_area),
    Label: Kind(label_registry.EVENT_LABEL_REGISTRY_UPDATED, ensure_label),
    Device: Kind(device_registry.EVENT_DEVICE_REGISTRY_UPDATED, ensure_device),
}
