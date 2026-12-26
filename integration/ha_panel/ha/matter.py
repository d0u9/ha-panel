"""The connection to a Matter Server, set through Home Assistant's own config flow."""

from homeassistant.config_entries import SOURCE_IGNORE, SOURCE_USER

from ..wanted import APPLIED, FAILED, WAITING, MatterServer, Outcome
from .flows import by_step, drive, on_entries
from .kind import Kind

DOMAIN = "matter"
SEVERAL = Outcome(FAILED, "Home Assistant has more than one Matter entry. Delete those you do not use under Settings > Devices & services > Matter.")


def connections(hass):
    """The Matter entries, without a discovery an administrator told Home Assistant to ignore."""
    return [entry for entry in hass.config_entries.async_entries(DOMAIN) if entry.source != SOURCE_IGNORE]


async def ensure_server(hass, server):
    """Add the connection, or give the one there is this address: Home Assistant's form does both, once the server answers."""
    entries = connections(hass)
    if len(entries) > 1:
        return SEVERAL
    if entries and entries[0].data.get("url") == server.url:
        return None
    result = await hass.config_entries.flow.async_init(DOMAIN, context={"source": SOURCE_USER})
    # On Home Assistant OS it first asks whether to use the server of its own app.
    answers = {"on_supervisor": {"use_addon": False}, "manual": {"url": server.url}}
    outcome = await drive(hass, result, by_step(answers), own=True, done=("reconfiguration_successful",), unreachable=("cannot_connect",))
    if outcome.state == WAITING:
        return Outcome(FAILED, f"Home Assistant cannot connect to the Matter Server at {server.url}. See whether the server runs and Home Assistant can reach it. "
                               "If the address is wrong, correct matter.url in integrations.json.")
    if outcome.state != APPLIED:
        return Outcome(FAILED, f"The Matter Server at {server.url} could not be set up: {outcome.reason}")
    return Outcome(APPLIED, change="updated" if entries else "created")


async def look_server(hass, _server):
    """Return the one connection, or None when it is missing or not unique."""
    entries = connections(hass)
    return MatterServer(entries[0].data["url"]) if len(entries) == 1 and entries[0].data.get("url") else None


KINDS = {MatterServer: Kind(on_entries((DOMAIN,)), ensure_server, look=look_server)}
