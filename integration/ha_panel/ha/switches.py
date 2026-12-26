"""Switch an entity on or off for a user, where Home Assistant declares both actions for it and lets the user control it."""

from homeassistant.auth.permissions.const import POLICY_CONTROL
from homeassistant.core import Context
from homeassistant.helpers.service import async_get_all_descriptions

from ..wanted import FAILED, Outcome, Switched
from .kind import Kind

ACTIONS = {True: "turn_on", False: "turn_off"}
# These have both actions, but no switch: the panel never enables an automation or runs a script, and the states of
# the others are not on and off, so a switch could not show them.
OTHERS = {"automation", "camera", "climate", "media_player", "script", "water_heater"}


def declared_for(state, action):
    """Whether the declaration of an action names this entity as a target."""
    return any(
        state.domain in target.get("domain", ())
        and (not (needed := target.get("supported_features")) or any(state.attributes.get("supported_features", 0) & feature == feature for feature in needed))
        for target in action.get("target", {}).get("entity", ()))


async def switchable(hass, user_id, entity_ids):
    """Return those of the entity IDs that this user can switch now."""
    user = await hass.auth.async_get_user(user_id)
    if user is None:
        return []
    declared = await async_get_all_descriptions(hass)
    return [
        entity_id for entity_id in entity_ids
        if (state := hass.states.get(entity_id)) and state.domain not in OTHERS
        and all(declared_for(state, declared.get(state.domain, {}).get(action, {})) for action in ACTIONS.values())
        and user.permissions.check_entity(entity_id, POLICY_CONTROL)
    ]


async def ensure_switched(hass, wanted):
    if not await switchable(hass, wanted.user_id, [wanted.entity_id]):
        return Outcome(FAILED, "This entity cannot be switched, or not by this user.")
    if hass.states.get(wanted.entity_id).state != ("on" if wanted.on else "off"):
        # With the user as its context Home Assistant checks the permission itself and names the user in its logbook.
        await hass.services.async_call(
            wanted.entity_id.partition(".")[0], ACTIONS[wanted.on], {"entity_id": wanted.entity_id},
            blocking=True, context=Context(user_id=wanted.user_id))
    return None


KINDS = {Switched: Kind(lambda _hass, _run: [], ensure_switched)}
