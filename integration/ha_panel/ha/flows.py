"""Find and answer Home Assistant's config flows and entries."""

from homeassistant.config_entries import SIGNAL_CONFIG_ENTRY_CHANGED, SOURCE_REAUTH
from homeassistant.data_entry_flow import InvalidData, UnknownFlow
from homeassistant.helpers.dispatcher import async_dispatcher_connect

from ..wanted import APPLIED, FAILED, WAITING, Outcome


def on_entries(domains):
    """Listen to entry changes of these integrations; they include a reauth request after a device refused its key."""

    def listen(hass, run):
        async def changed(_change, entry):
            if entry.domain in domains:
                await run()

        return [async_dispatcher_connect(hass, SIGNAL_CONFIG_ENTRY_CHANGED, changed)]

    return listen


def entry_mac(entry):
    """Unique IDs differ in case by integration, so it is ignored."""
    return (entry.unique_id or "").lower()


def find_entry(hass, domain, mac):
    """The domain's entry for the device."""
    return next((entry for entry in hass.config_entries.async_entries(domain) if entry_mac(entry) == mac), None)


def discovered(hass, domain, mac):
    """HA's flows in progress for the device, matched like find_entry."""
    flows = hass.config_entries.flow.async_progress_by_handler(domain)
    return [flow for flow in flows if (flow["context"].get("unique_id") or "").lower() == mac]


def by_step(answers):
    """Answer each form by its step ID from answers."""
    return lambda result: answers.get(result["step_id"])


async def renew_key(hass, entry, device, field, answer, done):
    """Answer Home Assistant's request for a new key of a known device; return None once the entry has the declared one."""
    for flow in hass.config_entries.flow.async_progress_by_handler(entry.domain, match_context={"source": SOURCE_REAUTH, "entry_id": entry.entry_id}):
        outcome = await drive(hass, flow, answer, own=False, done=done)
        if outcome.state != APPLIED:
            return outcome
    if device.secret and device.settings.get("encrypted") and entry.data.get(field) != device.secret:
        return Outcome(WAITING, "Home Assistant takes a new key once the device refuses the old one.")
    return None


async def drive(hass, result, answer, own, done, manager=None, unreachable=()):
    """Answer each form step once with answer(result), None when there is none.

    result may be a partial one from HA's progress list; configuring without input shows its current step, as HA's
    frontend does.

    A flow this started and could not finish is dropped, HA's own is left. Return applied once the
    flow finished or aborted with a reason in done, waiting when a form reports an error in unreachable (the
    device is not there yet), else failed with the problem.
    """
    flows = manager if manager is not None else hass.config_entries.flow
    if "type" not in result:
        result = await flows.async_configure(result["flow_id"])
    answered = set()
    while result["type"] in ("form", "menu") and result["step_id"] not in answered and (reply := answer(result)) is not None:
        answered.add(result["step_id"])
        try:
            result = await flows.async_configure(result["flow_id"], reply)
        except InvalidData as error:
            # The form rejected the answer; the flow is still at this step.
            if own:
                flows.async_abort(result["flow_id"])
            return Outcome(FAILED, f"Rejected at {result['step_id']}: {error}")
        except UnknownFlow:
            return Outcome(FAILED, "The configuration flow ended before it was answered.")
    if result["type"] in ("form", "menu"):
        if own:
            flows.async_abort(result["flow_id"])
        if set((result.get("errors") or {}).values()) & set(unreachable):
            return Outcome(WAITING, "The device does not answer.")
        return Outcome(FAILED, f"Stopped at {result['step_id']}: {result.get('errors') or 'no answer'}")
    if result["type"] == "abort" and result["reason"] not in done:
        return Outcome(FAILED, f"Aborted: {result['reason']}")
    if result["type"] not in ("create_entry", "abort"):
        return Outcome(FAILED, "Configuration flow did not complete.")
    return Outcome(APPLIED)
