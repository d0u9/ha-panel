"""The administrator-authored reverse proxy settings."""

import ipaddress
import json

from .items import Items, item_changes
from .store import InvalidData, Section
from .wanted import Proxy

SECTION = "http"
FILE = "http.json"
EMPTY = b"{}"
PROXY = "proxy"
HTTP_FIELDS = {"use_x_forwarded_for", "trusted_proxies"}


def decode_http(content):
    """Return the document; an empty one leaves HA's HTTP settings alone."""
    try:
        whole = json.loads(content)
        if whole == {}:
            return whole
        (name, document), = whole.items()
        proxies = document["trusted_proxies"]
        if name != PROXY or set(document) != HTTP_FIELDS or not isinstance(document["use_x_forwarded_for"], bool):
            raise ValueError()
        # HA stores each network in this canonical form, so declared and stored values compare exactly.
        if not isinstance(proxies, list) or any(str(ipaddress.ip_network(proxy)) != proxy for proxy in proxies):
            raise ValueError()
        return whole
    except (ValueError, TypeError, KeyError, AttributeError) as error:
        raise InvalidData("Invalid HTTP configuration.") from error


def validate_http(content):
    decode_http(content)


def decode(content):
    """The settings are one item with one field: they are tried together, so they change together."""
    return {name: {"settings": settings} for name, settings in decode_http(content).items()}


def encode(items):
    return json.dumps({name: item["settings"] for name, item in items.items()}).encode()


def wanted(change, _secrets):
    return Proxy(change.item["settings"])


def fields(proxy):
    return {"settings": proxy.settings}


ITEMS = Items(decode, encode, item_changes, wanted, fields, (Proxy,), restarts=True)
DEFINITION = Section(FILE, validate_http, default=EMPTY, items=ITEMS)
