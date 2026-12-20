"""Authenticated HTTP data and WebSocket change notifications."""

from aiohttp import web
from homeassistant.components import websocket_api
from homeassistant.components.http import HomeAssistantView
from homeassistant.core import callback
import voluptuous as vol

from .store import Conflict, InvalidData, POLICY_SECTION


class DataView(HomeAssistantView):
    url = "/api/ha_panel/{section}/{filename}"
    name = "api:ha_panel:data"
    requires_auth = True

    def __init__(self, hass, store, subscribers, policy, mqtt):
        self.hass = hass
        self.store = store
        self.subscribers = subscribers
        self.policy = policy
        self.mqtt = mqtt

    async def get(self, request, section, filename):
        try:
            content, version, mime = await self.hass.async_add_executor_job(
                self.store.read, section, filename
            )
        except FileNotFoundError as error:
            raise web.HTTPNotFound() from error
        return web.Response(
            body=content, content_type=mime,
            headers={"ETag": version, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"},
        )

    async def put(self, request, section, filename):
        if not request["hass_user"].is_admin:
            raise web.HTTPForbidden()
        expected = request.headers.get("If-Match")
        if expected is None:
            raise web.HTTPPreconditionRequired()
        try:
            version = await self.hass.async_add_executor_job(
                self.store.save, section, filename, await request.read(), expected
            )
        except Conflict as error:
            raise web.HTTPPreconditionFailed() from error
        except InvalidData as error:
            raise web.HTTPBadRequest(text=str(error)) from error
        except FileNotFoundError as error:
            raise web.HTTPNotFound() from error

        if section == POLICY_SECTION:
            await self.policy.reconcile()
            await self.mqtt.reconcile()
        for connection, message_id in tuple(self.subscribers):
            connection.send_message(websocket_api.event_message(message_id, {"section": section}))
        return web.Response(status=204, headers={"ETag": version})


def async_register_api(hass, store, policy, mqtt):
    subscribers = set()
    hass.http.register_view(DataView(hass, store, subscribers, policy, mqtt))

    @websocket_api.websocket_command({vol.Required("type"): "ha_panel/subscribe"})
    @callback
    def subscribe(hass, connection, msg):
        key = (connection, msg["id"])
        subscribers.add(key)
        connection.subscriptions[msg["id"]] = lambda: subscribers.discard(key)
        connection.send_result(msg["id"])

    @websocket_api.require_admin
    @websocket_api.websocket_command({vol.Required("type"): "ha_panel/entity_policy_status"})
    @callback
    def policy_status(hass, connection, msg):
        message_id = msg["id"]
        connection.send_result(message_id)
        connection.subscriptions[message_id] = policy.subscribe(
            lambda status: connection.send_message(websocket_api.event_message(message_id, status))
        )

    @websocket_api.websocket_command({vol.Required("type"): "ha_panel/mqtt_export_rules"})
    @websocket_api.async_response
    async def mqtt_rules(hass, connection, msg):
        try:
            rules = await mqtt.plan(connection.user)
        except InvalidData:
            connection.send_error(msg["id"], "invalid_config", "Invalid MQTT export rules.")
            return
        connection.send_result(msg["id"], rules)

    @websocket_api.require_admin
    @websocket_api.websocket_command({vol.Required("type"): "ha_panel/mqtt_export_status"})
    @websocket_api.async_response
    async def mqtt_status(hass, connection, msg):
        connection.send_result(msg["id"], await mqtt.status())

    websocket_api.async_register_command(hass, subscribe)
    websocket_api.async_register_command(hass, policy_status)
    websocket_api.async_register_command(hass, mqtt_rules)
    websocket_api.async_register_command(hass, mqtt_status)
