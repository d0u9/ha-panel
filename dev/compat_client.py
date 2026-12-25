"""What dev/compat.sh asks of the Home Assistant it started, from inside its container: installed, edit or kept."""

import asyncio
import json
from pathlib import Path
import sys

import aiohttp

URL = "http://127.0.0.1:8123"
CLIENT = f"{URL}/"
CONTRACT = Path("/opt/ha_panel")
RECORD = Path("/config/ha_panel/data/.applied.json")
SECONDS = 100
# Long enough for whatever a start would still apply.
QUIET_SECONDS = 15
AREA = {"area_id": "living_room", "name": "Edited area"}
EDITED, ADDED = "Edited automation", "Added automation"


async def sign_in(session):
    """Sign in as the declared owner and return an access token."""
    accounts = json.loads((CONTRACT / "desired/accounts/accounts.json").read_text())
    owner = next(name for name, account in accounts.items() if account["group"] == "owner")
    password = json.loads((CONTRACT / "credentials.json").read_text())["accounts"][owner]
    start = {"client_id": CLIENT, "handler": ["homeassistant", None], "redirect_uri": CLIENT}
    async with session.post(f"{URL}/auth/login_flow", json=start) as reply:
        flow = (await reply.json())["flow_id"]
    async with session.post(f"{URL}/auth/login_flow/{flow}", json={"client_id": CLIENT, "username": owner, "password": password}) as reply:
        code = (await reply.json())["result"]
    async with session.post(f"{URL}/auth/token", data={"client_id": CLIENT, "grant_type": "authorization_code", "code": code}) as reply:
        return (await reply.json())["access_token"]


async def ask(session, token, command):
    async with session.ws_connect(f"{URL}/api/websocket") as socket:
        await socket.receive_json()
        await socket.send_json({"type": "auth", "access_token": token})
        await socket.receive_json()
        await socket.send_json({"id": 1} | command)
        reply = await socket.receive_json()
        if not reply["success"]:
            raise ValueError(reply["error"])
        return reply["result"]


async def look(session):
    """Return the name of every area and of every loaded automation, script and scene."""
    token = await sign_in(session)
    areas = {area["area_id"]: area["name"] for area in await ask(session, token, {"type": "config/area_registry/list"})}
    states = await ask(session, token, {"type": "get_states"})
    names = {state["attributes"].get("friendly_name") for state in states
             if state["entity_id"].split(".")[0] in ("automation", "script", "scene") and state["state"] != "unavailable"}
    return areas, names


def recorded():
    sections = json.loads(RECORD.read_text())["sections"]
    return all(sections.get(folder.name, {}).get("items") for folder in (CONTRACT / "desired").iterdir())


async def installed(session):
    """Wait until everything the contract declares is there and recorded."""
    declared = json.loads((CONTRACT / "desired/registry/registry.json").read_text())["areas"]
    found = None
    for _ in range(SECONDS):
        try:
            areas, names = found = await look(session)
            if all(areas.get(key) == area["name"] for key, area in declared.items()) and "Example" in names and recorded():
                return
        except (OSError, KeyError, ValueError, aiohttp.ClientError) as error:
            # Not ready yet; the last reason is shown when it never is.
            found = repr(error)
        await asyncio.sleep(1)
    raise SystemExit(f"Not as declared: {found}")


async def edit(session):
    token = await sign_in(session)
    await ask(session, token, {"type": "config/area_registry/update"} | AREA)
    for key, alias in (("example-automation", EDITED), ("added", ADDED)):
        body = {"alias": alias, "triggers": [], "conditions": [], "actions": []}
        async with session.post(f"{URL}/api/config/automation/config/{key}", json=body, headers={"Authorization": f"Bearer {token}"}) as reply:
            reply.raise_for_status()


async def kept(session):
    await asyncio.sleep(QUIET_SECONDS)
    areas, names = await look(session)
    if areas.get(AREA["area_id"]) != AREA["name"] or not {EDITED, ADDED} <= names:
        raise SystemExit(f"Edits are gone: {areas}, {names}")


async def main(step):
    async with aiohttp.ClientSession() as session:
        await {"installed": installed, "edit": edit, "kept": kept}[step](session)


asyncio.run(main(sys.argv[1]))
