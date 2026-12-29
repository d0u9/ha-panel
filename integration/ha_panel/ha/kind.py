"""What the layer declares for each kind of object the panel can ask for."""

from typing import Callable, NamedTuple


class Kind(NamedTuple):
    # listen(hass, run) awaits run(...) when an object of this kind changes; returns the cancels.
    listen: Callable
    # Async; returns an Outcome when the object is not applied; may raise ValueError or HomeAssistantError.
    ensure: Callable
    # Async; returns every object of this kind the home has.
    read: Callable | None = None
    # The same for a kind Home Assistant answers at once, from any thread.
    current: Callable | None = None
    # Async; returns the home's version of one wanted object, or None when it has none.
    look: Callable | None = None
    # Async; the counterpart of ensure. An object already gone is dropped.
    drop: Callable | None = None
    # Async; returns what an export of one wanted object must have too: the entity ID, as an EntitySetting, of each of
    # its entities, or each Device and the labels of each entity that has a label.
    belongings: Callable | None = None
    # Async; whether an interruption left this object half made in a way that must not stay.
    unfinished: Callable | None = None
    # Whether it waits for onboarding, which makes the owner and default areas and would clash with these.
    after_onboarding: bool = False


def on_events(*events):
    return lambda hass, run: [hass.bus.async_listen(event, run) for event in events]
