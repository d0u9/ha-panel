"""What the layer declares for each kind of object the panel can ask for."""

from typing import Callable, NamedTuple


class Kind(NamedTuple):
    events: tuple
    # Async; returns an Outcome when the object is not applied; may raise ValueError or HomeAssistantError.
    ensure: Callable
    # Async; returns every object of this kind the home has.
    read: Callable | None = None
