"""Serve the panel's pages, HTTP routes and messages through Home Assistant."""

from aiohttp import web
from homeassistant.components import frontend, panel_custom, websocket_api
from homeassistant.components.http import KEY_HASS_USER, HomeAssistantView, StaticPathConfig
from homeassistant.core import callback
import voluptuous as vol

from ..serving import Caller, Message, Refused, Request, Route, Stream


def serve(hass, offer):
    KINDS[type(offer)](hass, offer)


async def serve_file(hass, path, file):
    """Serve one file to everyone, signed in or not."""
    await hass.http.async_register_static_paths([StaticPathConfig(path, str(file), False)])


async def serve_page(hass, module_url, page):
    """Publish the page; publishing it again replaces it."""
    frontend.async_remove_panel(hass, page.path, warn_if_unknown=False)
    await panel_custom.async_register_panel(
        hass,
        frontend_url_path=page.path,
        webcomponent_name="hapanel-root",
        sidebar_title=page.title,
        sidebar_icon="mdi:view-dashboard",
        module_url=module_url,
        config=page.settings,
        require_admin=page.admin,
    )


def serve_route(hass, route):
    async def handler(request, **params):
        user = request[KEY_HASS_USER]
        if route.admin and not user.is_admin:
            raise web.HTTPForbidden()
        parts = tuple([(part.filename, await part.read()) async for part in await request.multipart()]) if route.multipart else ()
        reply = await route.handle(Request(
            Caller(user.id, user.is_admin), params, request.query, request.headers,
            b"" if route.multipart else await request.read(), parts))
        if reply.status == 204:
            return web.Response(status=204, headers=reply.headers)
        return web.Response(status=reply.status, body=reply.content, content_type=reply.mime, headers=reply.headers)

    view = HomeAssistantView()
    view.url = route.path
    view.name = f"api:ha_panel:{route.method}:{route.path}"
    setattr(view, route.method, handler)
    hass.http.register_view(view)


def serve_message(hass, message):
    schema = {vol.Required("type"): message.name} | {vol.Required(field): kind for field, kind in message.fields.items()}

    @websocket_api.websocket_command(schema)
    @websocket_api.async_response
    async def command(_hass, connection, msg):
        try:
            caller = Caller(connection.user.id, connection.user.is_admin)
            result = await message.handle(caller, **{field: msg[field] for field in message.fields})
        except Refused as error:
            connection.send_error(msg["id"], error.code, str(error))
            return
        connection.send_result(msg["id"], result)

    websocket_api.async_register_command(hass, websocket_api.require_admin(command) if message.admin else command)


def serve_stream(hass, stream):
    @websocket_api.websocket_command({vol.Required("type"): stream.name})
    @callback
    def command(_hass, connection, msg):
        message_id = msg["id"]
        connection.send_result(message_id)
        connection.subscriptions[message_id] = stream.open(
            lambda content: connection.send_message(websocket_api.event_message(message_id, content)))

    websocket_api.async_register_command(hass, websocket_api.require_admin(command) if stream.admin else command)


KINDS = {Route: serve_route, Message: serve_message, Stream: serve_stream}
