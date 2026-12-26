"""The declaration of the Matter Server the home connects to."""

from urllib.parse import urlsplit

from .wanted import MatterServer


class Matter:
    domain = "matter"
    kind = MatterServer

    def valid(self, declaration):
        if not isinstance(declaration, dict) or declaration.keys() != {"url"} or not isinstance(declaration["url"], str):
            return False
        url = urlsplit(declaration["url"])
        # An address with a password in it would be shown and exported.
        return url.scheme in ("ws", "wss") and bool(url.hostname) and url.port != 0 and "@" not in url.netloc

    def fields(self, declaration):
        return dict(declaration)

    def declaration(self, item):
        return dict(item)

    def secrets(self, _item):
        return {}

    def wanted(self, change, _secrets):
        """Nothing for a removal: the names and areas of the Matter devices would go with the connection."""
        return MatterServer(change.after["url"]) if change.after else None

    def current(self, server):
        return {"url": server.url}

    def check_export(self, _server):
        """All that is declared of it can be exported."""
