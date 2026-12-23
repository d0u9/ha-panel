"""Home Assistant's first-run setup, completed from inside.

Home Assistant documents no interface for this, so what it needs is here and nowhere else: its steps,
their requests, the token and the session.
"""

import asyncio
from http import HTTPStatus

import aiohttp
from homeassistant.auth.providers import homeassistant as auth_ha
from yarl import URL

from ..wanted import APPLIED, FAILED, Account, Outcome, Owner
from .accounts import create_account, logins, onboarded
from .issues import DOMAIN
from .kind import Kind, on_events

WILDCARDS = {"0.0.0.0": "127.0.0.1", "::": "::1"}


class StepError(Exception):
    """A step that was not done, with a reason code; it never quotes an answer."""


async def ensure_owner(hass, owner):
    """Create the owner a new home lacks and complete every step left; return a failure as "step: reason code"."""
    setup = FirstRun(hass, owner)
    try:
        if onboarded(hass) and await setup.find_owner():
            return None
        async with asyncio.timeout(owner.seconds):
            created = await setup.complete()
    except TimeoutError:
        reason = "timeout"
    except StepError as error:
        reason = str(error)
    except Exception as error:
        # Nothing of this is documented, so a release may break it in any way; that must not stop the panel.
        # The error's text may name the account.
        reason = type(error).__name__
    else:
        return Outcome(APPLIED, change="created" if created else "completed")
    return Outcome(FAILED, f"{setup.step}: {reason}")


def server_address(hass):
    """Return where this Home Assistant's own web server answers."""
    host = (hass.http.server_host or ["127.0.0.1"])[0]
    return URL.build(scheme="https" if hass.http.context else "http", host=WILDCARDS.get(host, host), port=hass.http.server_port)


class FirstRun:
    def __init__(self, hass, owner):
        self.hass = hass
        self.owner = owner
        self.address = self.client = None
        self.step = "connect"

    async def complete(self):
        """Do what is left of the setup; return whether it created the owner."""
        self.address = server_address(self.hass)
        self.client = f"{self.address}/"
        # Home Assistant's shared session needs zeroconf and fails without a network. The certificate names another host.
        async with aiohttp.ClientSession(self.address, connector=aiohttp.TCPConnector(ssl=False)) as session:
            # An interruption may have lost the owner after every step was saved; the steps are then no longer offered.
            left = [] if onboarded(self.hass) else await self.steps_left(session)
            created = await self.create_owner(session, left)
            if left:
                await self.complete_steps(session, left)
            self.step = "status"
            if not onboarded(self.hass):
                raise StepError(f"incomplete {' '.join(await self.steps_left(session))}")
        return created

    async def steps_left(self, session):
        while True:
            try:
                async with session.get("/api/onboarding") as answer:
                    if answer.status != HTTPStatus.OK:
                        raise StepError(f"http_{answer.status}")
                    return [step["step"] for step in await answer.json() if not step["done"]]
            except aiohttp.ClientConnectorError:
                # The web server starts to listen shortly after the frontend is set up.
                await asyncio.sleep(self.hass.data[DOMAIN]["connect_seconds"])

    async def request(self, session, step, path, body, token=None):
        self.step = step
        headers = {"Authorization": f"Bearer {token}"} if token else {}
        async with session.post(f"/api/onboarding/{path}", json=body, headers=headers) as answer:
            # Forbidden is a step the wizard did meanwhile; whether the setup is complete is checked at the end.
            if answer.status not in (HTTPStatus.OK, HTTPStatus.FORBIDDEN):
                raise StepError(f"http_{answer.status}")

    async def find_owner(self):
        return next((user for user in await self.hass.auth.async_get_users() if user.is_owner), None)

    async def create_owner(self, session, left):
        self.step, owner = "user", self.owner
        if await self.find_owner():
            return False
        if any(not user.system_generated for user in await self.hass.auth.async_get_users()):
            # Home Assistant makes only its first user the owner.
            raise StepError("users_without_owner")
        await self.remove_leftover()
        if "user" in left:
            await self.request(session, "user", "users", {"client_id": self.client, "name": owner.name, "username": owner.username,
                                                          "password": owner.password, "language": owner.language})
            # The step is saved at once, the user a second later; an interruption between the other steps would lose it.
            await asyncio.sleep(self.hass.data[DOMAIN]["user_save_seconds"])
        else:
            # An interruption lost the user, which Home Assistant saves a second after it saved the step.
            await create_account(self.hass, auth_ha.async_get_provider(self.hass), Account(owner.username, owner.name, "admin", owner.password))
        return True

    async def remove_leftover(self):
        """Remove the password an interrupted setup saved without its user: it would keep the name taken."""
        if any(username == self.owner.username for username, _own, _user in await logins(self.hass)):
            return
        try:
            await auth_ha.async_get_provider(self.hass).async_remove_auth(self.owner.username)
        except auth_ha.InvalidUser:
            # Nothing was left behind.
            return

    async def complete_steps(self, session, left):
        """Do the steps after the owner, with a token of its own: a sign-in could fail and be logged as an attack."""
        user = await self.find_owner()
        if user is None or not user.credentials:
            raise StepError("no_owner")
        auth = self.hass.auth
        refresh = await auth.async_create_refresh_token(user, self.client, credential=user.credentials[0])
        try:
            token = auth.async_create_access_token(refresh)
            for step, body in (("core_config", {}), ("analytics", {}),
                               ("integration", {"client_id": self.client, "redirect_uri": f"{self.client}?auth_callback=1"})):
                if step in left:
                    await self.request(session, step, step, body, token)
        finally:
            auth.async_remove_refresh_token(refresh)


KINDS = {Owner: Kind(on_events(), ensure_owner)}
