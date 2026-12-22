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


def on_events(*events):
    return lambda hass, run: [hass.bus.async_listen(event, run) for event in events]
