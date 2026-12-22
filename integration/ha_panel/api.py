"""Authenticated HTTP data and WebSocket change notifications."""

import re

from aiohttp import web
from homeassistant.components import websocket_api
from homeassistant.components.http import HomeAssistantView
from homeassistant.core import callback
import voluptuous as vol

from .store import Conflict, InvalidData
from .ha.issues import report_conflicts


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
        if self.store.sections.get(section) and (self.store.sections[section].external_path or self.store.sections[section].project_actual) and not request["hass_user"].is_admin:
            raise web.HTTPForbidden()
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
        content = await request.read()
        return await save(self, request, section, lambda expected: self.store.save(section, filename, content, expected))


class SectionView(HomeAssistantView):
    """Save a section's document with its assets in one request, as multipart form data."""

    url = "/api/ha_panel/{section}"
    name = "api:ha_panel:section"
    requires_auth = True

    def __init__(self, hass, store, subscribers, reconcilers):
        self.hass = hass
        self.store = store
        self.subscribers = subscribers
        self.reconcilers = reconcilers

    async def put(self, request, section):
        files = {}
        async for part in await request.multipart():
            if part.filename is None or part.filename in files:
                raise web.HTTPBadRequest(text="Each part must be one distinct file.")
            files[part.filename] = await part.read()
        if not files:
            raise web.HTTPBadRequest(text="No files.")
        return await save(self, request, section, lambda expected: self.store.save_section(section, files, expected))


def expected_revision(request):
    """The document revision a save expects: If-Match, or none when If-None-Match is *."""
    if request.headers.get("If-None-Match") == "*":
        return None
    expected = request.headers.get("If-Match")
    if expected is None:
        raise web.HTTPPreconditionRequired()
    # A compressing reverse proxy marks the ETag weak (W/) or tags the encoding
    # ("...-zstd"); the revision it names is unchanged.
    return re.sub(r'^W/|-(?:gzip|br|zstd|deflate)(?=")', "", expected)


async def save(view, request, section, write):
    """Run write(expected) in the executor, then reconcile the section and notify subscribers."""
    if not request["hass_user"].is_admin:
        raise web.HTTPForbidden()
    expected = expected_revision(request)
    try:
        version = await view.hass.async_add_executor_job(write, expected)
    except Conflict as error:
        raise web.HTTPPreconditionFailed() from error
    except InvalidData as error:
        raise web.HTTPBadRequest(text=str(error)) from error
    except FileNotFoundError as error:
        raise web.HTTPNotFound() from error
    if section in view.reconcilers:
        await view.reconcilers[section].reconcile()
    for connection, message_id in tuple(view.subscribers):
        connection.send_message(websocket_api.event_message(message_id, {"section": section}))
    return web.Response(status=204, headers={"ETag": version} if version else {})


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
        section = request.query.get("section")
        try:
            content = await self.hass.async_add_executor_job(self.store.export_package, section)
        except FileNotFoundError as error:
            raise web.HTTPNotFound() from error
        except InvalidData as error:
            raise web.HTTPBadRequest(text=str(error)) from error
        name = f"ha-panel-{section}.zip" if section else "ha-panel-config.zip"
        return web.Response(
            body=content, content_type="application/zip",
            headers={"Content-Disposition": f'attachment; filename="{name}"', "Cache-Control": "no-store"},
        )


class ConfigurationStatusView(HomeAssistantView):
    url = "/api/ha_panel/configuration-status"
    name = "api:ha_panel:configuration_status"
    requires_auth = True

    def __init__(self, hass, store):
        self.hass = hass
        self.store = store

    async def get(self, request):
        if not request["hass_user"].is_admin:
            raise web.HTTPForbidden()
        statuses = await self.hass.async_add_executor_job(self.store.statuses)
        return web.json_response(statuses)


class ConflictView(HomeAssistantView):
    url = "/api/ha_panel/conflicts/{section}/{version}"
    name = "api:ha_panel:conflicts"
    requires_auth = True

    def __init__(self, hass, store):
        self.hass = hass
        self.store = store

    async def get(self, request, section, version):
        if not request["hass_user"].is_admin:
            raise web.HTTPForbidden()
        try:
            content = await self.hass.async_add_executor_job(self.store.export_conflict, section, version)
        except FileNotFoundError as error:
            raise web.HTTPNotFound() from error
        return web.Response(body=content, content_type="application/zip", headers={"Cache-Control": "no-store"})

    async def delete(self, request, section, version):
        if not request["hass_user"].is_admin:
            raise web.HTTPForbidden()
        try:
            await self.hass.async_add_executor_job(self.store.resolve_conflict, section, version)
        except FileNotFoundError as error:
            raise web.HTTPNotFound() from error
        report_conflicts(self.hass, await self.hass.async_add_executor_job(self.store.statuses))
        return web.Response(status=204)


def async_register_api(hass, store, policy, reconcilers):
    subscribers = set()
    hass.http.register_view(ExportView(hass, store))
    hass.http.register_view(ConfigurationStatusView(hass, store))
    hass.http.register_view(ConflictView(hass, store))
    hass.http.register_view(DataView(hass, store, subscribers, reconcilers))
    hass.http.register_view(SectionView(hass, store, subscribers, reconcilers))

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
