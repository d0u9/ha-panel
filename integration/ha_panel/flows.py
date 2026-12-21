"""Find and answer HA config flows and entries for a device ha_panel declares by its MAC."""


def find_entry(hass, domain, mac):
    """The domain's entry for the device; unique IDs differ in case by integration, so it is ignored."""
    return next((entry for entry in hass.config_entries.async_entries(domain) if (entry.unique_id or "").lower() == mac), None)


def discovered(hass, domain, mac):
    """HA's flows in progress for the device, matched like find_entry."""
    flows = hass.config_entries.flow.async_progress_by_handler(domain)
    return [flow for flow in flows if (flow["context"].get("unique_id") or "").lower() == mac]


def by_step(answers):
    """Answer each form by its step ID from answers."""
    return lambda result: answers.get(result["step_id"])


async def drive(hass, result, answer, own, done, manager=None):
    """Answer each form step once with answer(result), None when there is none.

    result may be a partial one from HA's progress list; configuring without input shows its current step, as HA's
    frontend does.

    A flow this started and could not finish is dropped, HA's own is left. Return "" once the flow
    finished or aborted with a reason in done, else the problem.
    """
    flows = manager if manager is not None else hass.config_entries.flow
    if "type" not in result:
        result = await flows.async_configure(result["flow_id"])
    answered = set()
    while result["type"] in ("form", "menu") and result["step_id"] not in answered and (reply := answer(result)) is not None:
        answered.add(result["step_id"])
        result = await flows.async_configure(result["flow_id"], reply)
    if result["type"] in ("form", "menu"):
        if own:
            flows.async_abort(result["flow_id"])
        return f"Stopped at {result['step_id']}: {result.get('errors') or 'no answer'}"
    if result["type"] == "abort" and result["reason"] not in done:
        return f"Aborted: {result['reason']}"
    if result["type"] not in ("create_entry", "abort"):
        return "Configuration flow did not complete."
    return ""
