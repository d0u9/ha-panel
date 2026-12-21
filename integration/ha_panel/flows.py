"""Answer the forms of an HA config flow for a device ha_panel declares."""


async def drive(hass, result, answers, own, done):
    """Answer each form step once; a flow this started and could not finish is dropped, HA's own is left.

    Return "" once the flow finished or aborted with a reason in done, else the problem.
    """
    flows = hass.config_entries.flow
    answered = set()
    while result["type"] == "form" and result["step_id"] in answers and result["step_id"] not in answered:
        answered.add(result["step_id"])
        result = await flows.async_configure(result["flow_id"], answers[result["step_id"]])
    if result["type"] == "form":
        if own:
            flows.async_abort(result["flow_id"])
        return f"Stopped at {result['step_id']}: {result.get('errors') or 'no answer'}"
    if result["type"] == "abort" and result["reason"] not in done:
        return f"Aborted: {result['reason']}"
    return ""
