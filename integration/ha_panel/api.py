"""The panel API: every path and message the frontend may use for panel data."""

import asyncio
from datetime import UTC, datetime
from functools import wraps
import json
import re

from .conflicts import KeptCopies, compared
from .serving import Message, Reply, Route, Stream
from .store import Conflict, InvalidData

BASE = "/api/ha_panel"
NO_STORE = {"Cache-Control": "no-store"}


class Rejected(Exception):
    def __init__(self, status, reason=""):
        super().__init__(reason)
        self.status = status


def expected_revision(headers):
    """The document revision a save expects: If-Match, or none when If-None-Match is *."""
    if headers.get("If-None-Match") == "*":
        return None
    expected = headers.get("If-Match")
    if expected is None:
        raise Rejected(428)
    # A compressing reverse proxy marks the ETag weak (W/) or tags the encoding
    # ("...-zstd"); the revision it names is unchanged.
    return re.sub(r'^W/|-(?:gzip|br|zstd|deflate)(?=")', "", expected)


def answered(handle):
    """Turn the store's refusals into replies."""

    @wraps(handle)
    async def run(self, request):
        try:
            return await handle(self, request)
        except Rejected as error:
            return Reply(error.status, str(error).encode())
        except Conflict:
            return Reply(412)
        except InvalidData as error:
            return Reply(400, str(error).encode())
        except FileNotFoundError:
            return Reply(404)

    return run


class PanelApi:
    def __init__(self, home, store, reconcilers, actual, left_out):
        self.home = home
        self.store = store
        self.reconcilers = reconcilers
        # Async; returns the documents of sections whose values the home has.
        self.actual = actual
        # Async; returns what the home has that no export has, by section.
        self.left_out = left_out
        self.listeners = set()

    def offers(self, policy_status):
        """What to serve; fixed paths come before the ones a section name would match."""
        return (
            Route("get", f"{BASE}/export", self.export),
            Route("get", f"{BASE}/configuration-status", self.configuration_status),
            Route("get", f"{BASE}/conflicts/{{section}}/{{version}}", self.read_conflict),
            Route("delete", f"{BASE}/conflicts/{{section}}/{{version}}", self.resolve_conflict),
            Route("get", f"{BASE}/{{section}}/{{filename}}", self.read, admin=False),
            Route("put", f"{BASE}/{{section}}/{{filename}}", self.save_document),
            Route("put", f"{BASE}/{{section}}", self.save_section, multipart=True),
            Message("ha_panel/device_references", self.device_references, {"device_ids": [str]}),
            Stream("ha_panel/subscribe", self.listen, admin=False),
            Stream("ha_panel/entity_policy_status", policy_status),
        )

    def listen(self, send):
        """Tell send which section changed after each save."""
        self.listeners.add(send)
        return lambda: self.listeners.discard(send)

    async def device_references(self, _caller, device_ids):
        return await self.home.device_references(device_ids)

    @answered
    async def read(self, request):
        section = request.params["section"]
        definition = self.store.sections.get(section)
        if definition and not definition.public and not request.caller.admin:
            raise Rejected(403)
        filename = request.params["filename"]
        content, version, mime = await asyncio.to_thread(self.store.read, section, filename)
        if definition and definition.items and filename == definition.document:
            # As the home has it now, so that an edit starts from that; the revision stays the stored document's.
            # What it cannot tell completely is shown as stored; the export reports why.
            current = (await self.actual(section)).get(section)
            content = current if isinstance(current, bytes) else content
        return Reply(content=content, mime=mime, headers=NO_STORE | {"ETag": version, "X-Content-Type-Options": "nosniff"})

    @answered
    async def save_document(self, request):
        section, filename = request.params["section"], request.params["filename"]
        return await self.save(request, self.store.save, section, filename, request.content)

    @answered
    async def save_section(self, request):
        """Save a section's document with its assets in one request."""
        files = dict(request.parts)
        if None in files or len(files) != len(request.parts):
            raise Rejected(400, "Each part must be one distinct file.")
        if not files:
            raise Rejected(400, "No files.")
        return await self.save(request, self.store.save_section, request.params["section"], files)

    async def save(self, request, write, section, *content):
        """Write, then reconcile the section and tell listeners."""
        version = await asyncio.to_thread(write, section, *content, expected_revision(request.headers))
        if section in self.reconcilers:
            await self.reconcilers[section].reconcile()
        for send in tuple(self.listeners):
            send({"section": section})
        return Reply(204, headers={"ETag": version} if version else {})

    @answered
    async def export(self, request):
        section = request.query.get("section")
        actual, left_out = await self.actual(), await self.left_out()
        info = None if section else await asyncio.to_thread(self.store.export_info, datetime.now(UTC).isoformat(timespec="seconds"))
        content = await asyncio.to_thread(self.store.export_package, section, actual, left_out, info)
        # The browser names the file: it knows the user's local time.
        return Reply(content=content, mime="application/zip", headers=NO_STORE | {"Content-Disposition": "attachment"})

    async def configuration_status(self, _request):
        statuses = await compared(self.store, self.actual)
        for section, found in (await self.left_out()).items():
            statuses[section]["notExported"] = [f"{one['item']}: {', '.join(one['options'])}" for one in found]
        return Reply(content=json.dumps(statuses).encode(), mime="application/json")

    @answered
    async def read_conflict(self, request):
        content = await asyncio.to_thread(self.store.export_conflict, request.params["section"], request.params["version"])
        return Reply(content=content, mime="application/zip", headers=NO_STORE)

    @answered
    async def resolve_conflict(self, request):
        error = await KeptCopies(self.home, self.store, self.actual).delete(request.params["section"], [request.params["version"]])
        return Reply(500, error.encode()) if error else Reply(204)
