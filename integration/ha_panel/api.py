"""Authenticated HTTP data and WebSocket change notifications."""

from aiohttp import web
from homeassistant.components import websocket_api
from homeassistant.components.http import HomeAssistantView
from homeassistant.core import callback
import voluptuous as vol

from .store import Conflict, InvalidData


class DataView(HomeAssistantView):
    url = "/api/ha_panel/{section}/{filename}"
    name = "api:ha_panel:data"
    requires_auth = True

    def __init__(self, hass, store, subscribers, reconcilers):
        self.hass = hass
        self.store = store
        self.subscribers = subscribers
        self.reconcilers = reconcilers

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

        if section in self.reconcilers:
            await self.reconcilers[section].reconcile()
        for connection, message_id in tuple(self.subscribers):
            connection.send_message(websocket_api.event_message(message_id, {"section": section}))
        return web.Response(status=204, headers={"ETag": version})


class ExportView(HomeAssistantView):
    url = "/api/ha_panel/export"
    name = "api:ha_panel:export"
    requires_auth = True

    def __init__(self, hass, store):
        self.hass = hass
        self.store = store

    async def get(self, request):
        if not request["hass_user"].is_admin:
            raise web.HTTPForbidden()
        content = await self.hass.async_add_executor_job(self.store.export_package)
        return web.Response(
            body=content, content_type="application/zip",
            headers={"Content-Disposition": 'attachment; filename="ha-panel-config.zip"', "Cache-Control": "no-store"},
        )


def async_register_api(hass, store, policy, reconcilers):
    subscribers = set()
    hass.http.register_view(DataView(hass, store, subscribers, reconcilers))
    hass.http.register_view(ExportView(hass, store))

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

    websocket_api.async_register_command(hass, subscribe)
    websocket_api.async_register_command(hass, policy_status)
