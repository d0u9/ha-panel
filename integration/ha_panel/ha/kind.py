"""What the layer declares for each kind of object the panel can ask for."""

from typing import Callable, NamedTuple


class Kind(NamedTuple):
    event: str
    # Returns an Outcome when the object is not applied; may raise ValueError or HomeAssistantError.
    ensure: Callable
