"""Complete an invented new home's first-run setup, from the contract to the requests it answers."""

from functools import partial
import importlib
import json
from pathlib import Path
import sys
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import AsyncMock, Mock, patch

from support import module

ROOT = Path(__file__).resolve().parents[2] / "integration/ha_panel"
STEPS = ["user", "core_config", "analytics", "integration"]
SETTINGS = {"language": "en", "onboarding_seconds": 5}
ACCOUNTS = {"bob": {"name": "Bob", "group": "user"}, "alice": {"name": "Alice", "group": "owner"}}


class InvalidUser(RuntimeError):
    pass


class ConnectorError(OSError):
    pass


class Address(str):
    @staticmethod
    def build(scheme, host, port):
        return Address(f"{scheme}://{host}:{port}")


class Answer:
    def __init__(self, status, content=None):
        self.status, self.content = status, content

    async def json(self):
        return self.content

    async def __aenter__(self):
        return self

    async def __aexit__(self, *_error):
        return False


class HomeAssistant:
    """The part of Home Assistant the first-run setup touches."""

    def __init__(self, done=(), users=(), passwords=(), refused=0, answers=None, extra=()):
        self.steps, self.done, self.users, self.passwords = STEPS + list(extra), list(done), list(users), set(passwords)
        self.refused, self.answers, self.requests, self.tokens, self.address = refused, answers or {}, [], {}, None
        self.auth = SimpleNamespace(async_get_users=AsyncMock(side_effect=lambda: self.users), async_create_refresh_token=AsyncMock(side_effect=self.give_token),
                                    async_create_access_token=lambda refresh: f"access-{refresh}", async_remove_refresh_token=lambda refresh: self.tokens.pop(refresh))
        # Home Assistant offers the steps only when it started without them all done.
        self.offered = not self.onboarded()
        self.http = SimpleNamespace(server_host=None, server_port=8123, context=None)
        self.data = {"ha_panel": {"user_save_seconds": 0, "connect_seconds": 0}}

    def onboarded(self):
        return set(self.done) == set(self.steps)

    async def give_token(self, user, client, credential):
        self.tokens["refresh"] = user
        return "refresh"

    def add_user(self, username, owner):
        self.passwords.add(username)
        self.users.append(SimpleNamespace(is_owner=owner, system_generated=False, credentials=[username]))

    async def remove_password(self, username):
        if username not in self.passwords:
            raise InvalidUser
        self.passwords.remove(username)

    def session(self, address, connector):
        self.address = address
        return Session(SimpleNamespace(get=self.get, post=self.post))

    def get(self, path):
        if self.refused:
            self.refused -= 1
            raise ConnectorError
        if not self.offered:
            return Answer(404)
        return Answer(200, [{"step": step, "done": step in self.done} for step in self.steps])

    def post(self, path, json, headers):
        step = {"users": "user"}.get(path.rpartition("/")[2], path.rpartition("/")[2])
        self.requests.append((step, headers.get("Authorization")))
        if step in self.answers:
            return self.answers[step](self)
        if step == "user":
            if json["username"] in self.passwords:
                return Answer(500)
            self.add_user(json["username"], True)
        elif headers.get("Authorization") != "Bearer access-refresh":
            return Answer(401)
        self.done.append(step)
        return Answer(200)


class Session:
    def __init__(self, entered):
        self.entered = entered

    async def __aenter__(self):
        return self.entered

    async def __aexit__(self, *_error):
        return False


class OnboardTest(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.contract = Path(folder.name).resolve()
        self.declare(ACCOUNTS, {"alice": "a-pass"})

    def declare(self, accounts, passwords):
        (self.contract / "desired/accounts").mkdir(parents=True, exist_ok=True)
        (self.contract / "desired/accounts/accounts.json").write_text(json.dumps(accounts))
        (self.contract / "credentials.json").write_text(json.dumps({"accounts": passwords}))

    async def onboard(self, hass, contract=True, settings=SETTINGS):
        async def create_account(_hass, _provider, account):
            self.assertEqual((account.group, account.password), ("admin", "a-pass"))
            hass.add_user(account.username, True)

        async def logins(_hass):
            return [(name, True, user) for user in hass.users for name in user.credentials]

        provider = SimpleNamespace(async_remove_auth=hass.remove_password)
        modules = {
            "onboard_ha_panel": module("onboard_ha_panel", __path__=[str(ROOT)]),
            "onboard_ha_panel.ha": module("onboard_ha_panel.ha", __path__=[str(ROOT / "ha")]),
            "onboard_ha_panel.ha.accounts": module("accounts", create_account=create_account, logins=logins, onboarded=HomeAssistant.onboarded),
            "onboard_ha_panel.ha.issues": module("issues", DOMAIN="ha_panel"),
            "yaml": module("yaml", safe_load=json.loads, YAMLError=ValueError),
            "yarl": module("yarl", URL=Address),
            "aiohttp": module("aiohttp", ClientSession=hass.session, TCPConnector=Mock(), ClientError=OSError, ClientConnectorError=ConnectorError),
            "homeassistant": module("homeassistant"),
            "homeassistant.auth": module("homeassistant.auth"),
            "homeassistant.auth.providers": module("homeassistant.auth.providers"),
            "homeassistant.auth.providers.homeassistant": module("p", async_get_provider=lambda _hass: provider, InvalidUser=InvalidUser),
            "homeassistant.exceptions": module("e", HomeAssistantError=RuntimeError),
        }
        with patch.dict(sys.modules, modules):
            onboard = importlib.import_module("onboard_ha_panel.onboard")
            layer = importlib.import_module("onboard_ha_panel.ha.onboarding")
            wanted = importlib.import_module("onboard_ha_panel.wanted")

        async def ensure(owner):
            return await layer.ensure_owner(hass, owner) or wanted.Outcome(wanted.APPLIED)

        async def read(_kind):
            return [wanted.ExistingAccount(user.credentials[0], "id", False, user.is_owner) for user in hass.users]

        self.ensure = partial(layer.ensure_owner, hass)
        home = SimpleNamespace(read=read, ensure=ensure, onboarded=hass.onboarded)
        return await onboard.onboard(self.contract if contract else None, home, settings)

    async def test_a_new_home_gets_its_owner_and_every_step(self):
        # The web server listens only a little later.
        hass = HomeAssistant(refused=2)
        self.assertEqual(await self.onboard(hass), ("created", ""))
        self.assertTrue(hass.onboarded())
        self.assertEqual(hass.requests, [("user", None), *((step, "Bearer access-refresh") for step in STEPS[1:])])
        # Its token does not stay behind in the owner's profile.
        self.assertEqual(hass.tokens, {})

    async def test_a_complete_home_is_left_alone(self):
        hass = HomeAssistant(done=STEPS)
        hass.add_user("alice", True)
        self.assertEqual(await self.onboard(hass), ("existing", ""))
        self.assertIsNone(await self.ensure(None))
        self.assertEqual((hass.requests, hass.address), ([], None))

    async def test_without_a_contract_the_wizard_is_left_to_the_administrator(self):
        hass = HomeAssistant()
        self.assertEqual(await self.onboard(hass, contract=False), ("missing", ""))
        self.assertEqual(hass.requests, [])

    async def test_an_interrupted_setup_continues_with_the_first_step_left(self):
        hass = HomeAssistant(done=STEPS[:2])
        hass.add_user("alice", True)
        self.assertEqual(await self.onboard(hass), ("existing", ""))
        self.assertEqual([step for step, _ in hass.requests], STEPS[2:])

    async def test_a_password_saved_without_its_user_does_not_keep_the_name_taken(self):
        hass = HomeAssistant(passwords=["alice"])
        self.assertEqual(await self.onboard(hass), ("created", ""))
        self.assertTrue(hass.onboarded())

    async def test_an_owner_lost_after_its_step_was_saved_is_made_again(self):
        hass = HomeAssistant(done=["user"], passwords=["alice"])
        self.assertEqual(await self.onboard(hass), ("created", ""))
        self.assertTrue(hass.onboarded())
        self.assertNotIn("user", [step for step, _ in hass.requests])

    async def test_an_owner_lost_after_every_step_was_saved_is_made_again(self):
        # Otherwise the next account the panel makes would become the owner.
        hass = HomeAssistant(done=STEPS, passwords=["alice"])
        self.assertEqual(await self.onboard(hass), ("created", ""))
        self.assertEqual(([user.credentials for user in hass.users], hass.requests), ([["alice"]], []))

    async def test_a_home_with_users_but_no_owner_is_not_touched(self):
        hass = HomeAssistant()
        hass.add_user("carol", False)
        self.assertEqual(await self.onboard(hass), ("missing", "user: users_without_owner"))
        self.assertEqual((hass.requests, hass.passwords), ([], {"carol"}))

    async def test_a_step_the_wizard_did_meanwhile_is_no_failure(self):
        def done_already(hass):
            hass.done.append("analytics")
            return Answer(403)

        hass = HomeAssistant(answers={"analytics": done_already})
        self.assertEqual(await self.onboard(hass), ("created", ""))

    async def test_a_failure_names_the_step_and_never_the_account(self):
        def broken(_hass):
            raise OSError("alice a-pass")

        for name, hass, expected in (("refused", HomeAssistant(answers={"analytics": lambda _hass: Answer(500)}), ("created", "analytics: http_500")),
                                     ("broken", HomeAssistant(answers={"user": broken}), ("missing", "user: OSError")),
                                     ("new step", HomeAssistant(extra=["example"]), ("created", "status: incomplete example"))):
            with self.subTest(name):
                self.assertEqual(await self.onboard(hass), expected)
                self.assertEqual(hass.tokens, {})

    async def test_whatever_a_new_release_breaks_is_a_failure_like_any_other(self):
        hass = HomeAssistant()
        del hass.http.server_port
        self.assertEqual(await self.onboard(hass), ("missing", "connect: AttributeError"))
        hass = HomeAssistant()
        del hass.auth.async_create_refresh_token
        self.assertEqual(await self.onboard(hass), ("created", "user: AttributeError"))

    async def test_a_home_that_never_answers_ends_with_the_time_limit(self):
        hass = HomeAssistant(refused=10**9)
        self.assertEqual(await self.onboard(hass, settings=SETTINGS | {"onboarding_seconds": 0.05}), ("missing", "connect: timeout"))

    async def test_a_contract_without_a_usable_owner_is_reported(self):
        for accounts, passwords, reason in ((ACCOUNTS, {}, "The owner's password is missing in the credentials file."),
                                            ({"bob": ACCOUNTS["bob"]}, {}, "Exactly one account must have the group owner, found 0."),
                                            (None, {}, "The contract declares no owner.")):
            with self.subTest(reason):
                self.declare(accounts, passwords)
                hass = HomeAssistant()
                self.assertEqual(await self.onboard(hass), ("missing", reason))
                self.assertEqual(hass.requests, [])

    async def test_the_address_follows_the_web_server(self):
        for host, context, expected in ((None, None, "http://127.0.0.1:8123"), (["0.0.0.0", "::"], None, "http://127.0.0.1:8123"),
                                        (["::"], None, "http://::1:8123"), (["192.0.2.5"], object(), "https://192.0.2.5:8123")):
            with self.subTest(expected):
                hass = HomeAssistant()
                hass.http.server_host, hass.http.context = host, context
                await self.onboard(hass)
                self.assertEqual(hass.address, expected)


if __name__ == "__main__":
    unittest.main()
