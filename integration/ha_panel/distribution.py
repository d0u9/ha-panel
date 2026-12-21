"""Administrator-only, read-only access to the Data Hub distribution contracts."""

from urllib.parse import urlsplit

from aiohttp import ClientError, ClientTimeout
from homeassistant.components import websocket_api
from homeassistant.helpers import config_validation as cv
from homeassistant.helpers.aiohttp_client import async_get_clientsession
import voluptuous as vol


class HubUnavailable(Exception):
    """The Data Hub could not answer the request."""


def hub_url(value):
    url = urlsplit(cv.url(value))
    if url.scheme not in ("http", "https") or url.username or url.password or url.query or url.fragment:
        raise vol.Invalid("Data Hub URL must use HTTP(S) without credentials, query, or fragment.")
    return value.rstrip("/")


DATA_HUB_SCHEMA = vol.Schema({
    vol.Required("base_url"): hub_url,
    vol.Required("token"): cv.string,
})



class DistributionGateway:
    def __init__(self, hass, settings):
        self.hass = hass
        self.settings = settings

    async def request(self, operation, block=None):
        if not self.settings:
            raise HubUnavailable("Data Hub is not configured.")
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
                    raise HubUnavailable("Data Hub refused the request.")
                # n8n's text webhook response can label a JSON body as text/html.
                result = await response.json(content_type=None)
                if not isinstance(result, dict):
                    raise HubUnavailable("Invalid Data Hub response.")
                return result
        except (ClientError, TimeoutError, ValueError) as error:
            raise HubUnavailable("Data Hub is unavailable.") from error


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
    except HubUnavailable as error:
        connection.send_error(msg["id"], "data_hub_unavailable", str(error))
        return
    connection.send_result(msg["id"], result)
