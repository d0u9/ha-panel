"""Administrator-only, read-only access to n8n distribution contracts."""

from urllib.parse import urlsplit

from aiohttp import ClientError, ClientTimeout
from homeassistant.components import websocket_api
from homeassistant.helpers import config_validation as cv
from homeassistant.helpers.aiohttp_client import async_get_clientsession
import voluptuous as vol


class N8nUnavailable(Exception):
    """n8n could not answer the request."""


def n8n_url(value):
    url = urlsplit(cv.url(value))
    if url.scheme not in ("http", "https") or url.username or url.password or url.query or url.fragment:
        raise vol.Invalid("n8n URL must use HTTP(S) without credentials, query, or fragment.")
    return value.rstrip("/")


N8N_SCHEMA = vol.Schema({
    vol.Required("base_url"): n8n_url,
    vol.Required("token"): cv.string,
})



class DistributionGateway:
    def __init__(self, hass, settings):
        self.hass = hass
        self.settings = settings

    async def request(self, operation, block=None):
        if not self.settings:
            raise N8nUnavailable("n8n is not configured.")
        path = f"/webhook/hub/distribution/ha/{operation}"
        session = async_get_clientsession(self.hass)
        try:
            async with session.request(
                "GET" if block is None else "POST",
                self.settings["base_url"] + path,
                headers={"Authorization": f"Bearer {self.settings['token']}"},
                json=block, allow_redirects=False, timeout=ClientTimeout(total=10),
            ) as response:
                if response.status != 200 and not (operation == "validate" and response.status == 422):
                    raise N8nUnavailable("n8n refused the request.")
                # n8n's text webhook response can label a JSON body as text/html.
                result = await response.json(content_type=None)
                if not isinstance(result, dict):
                    raise N8nUnavailable("Invalid n8n response.")
                return result
        except (ClientError, TimeoutError, ValueError) as error:
            raise N8nUnavailable("n8n is unavailable.") from error


def async_register_distribution_api(hass, settings):
    gateway = DistributionGateway(hass, settings)

    @websocket_api.require_admin
    @websocket_api.websocket_command({vol.Required("type"): "ha_panel/distribution_schema"})
    @websocket_api.async_response
    async def schema(hass, connection, msg):
        await respond(connection, msg, gateway, "schema")

    @websocket_api.require_admin
    @websocket_api.websocket_command({
        vol.Required("type"): "ha_panel/distribution_validate",
        vol.Required("block"): dict,
    })
    @websocket_api.async_response
    async def validate(hass, connection, msg):
        await respond(connection, msg, gateway, "validate", msg["block"])

    @websocket_api.require_admin
    @websocket_api.websocket_command({vol.Required("type"): "ha_panel/distribution_status"})
    @websocket_api.async_response
    async def status(hass, connection, msg):
        await respond(connection, msg, gateway, "status")

    for command in (schema, validate, status):
        websocket_api.async_register_command(hass, command)


async def respond(connection, msg, gateway, operation, block=None):
    try:
        result = await gateway.request(operation, block)
    except N8nUnavailable as error:
        connection.send_error(msg["id"], "n8n_unavailable", str(error))
        return
    connection.send_result(msg["id"], result)
