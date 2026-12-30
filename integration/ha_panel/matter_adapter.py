"""The declaration of the Matter Server the home connects to."""

from urllib.parse import urlsplit

from .wanted import MatterServer


class Matter:
    domain = "matter"
    kind = MatterServer

    def valid(self, item):
        if not isinstance(item, dict) or item.keys() != {"url"} or not isinstance(item["url"], str):
            return False
        url = urlsplit(item["url"])
        # An address with a password in it would be shown and exported.
        return url.scheme in ("ws", "wss") and bool(url.hostname) and url.port != 0 and "@" not in url.netloc

    def normal(self, item):
        return item

    def secrets(self, _item):
        return {}

    def wanted(self, change, _secrets):
        """Nothing for a removal: the names and areas of the Matter devices would go with the connection."""
        return MatterServer(change.after["url"]) if change.after else None

    def current(self, server):
        return {"url": server.url}

    def check_export(self, _server):
        """All that is declared of it can be exported."""
