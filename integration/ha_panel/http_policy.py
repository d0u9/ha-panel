"""The administrator-authored reverse proxy settings."""

import ipaddress
import json

from .items import Items, item_changes
from .store import InvalidData, Section
from .wanted import Proxy

SECTION = "http"
FILE = "http.json"
EMPTY = b"{}"
HTTP_FIELDS = {"use_x_forwarded_for", "trusted_proxies"}


def decode_http(content):
    """Return the declared proxy settings; an empty object leaves HA's HTTP settings alone."""
    try:
        document = json.loads(content)
        if document == {}:
            return document
        proxies = document["trusted_proxies"]
        if set(document) != HTTP_FIELDS or not isinstance(document["use_x_forwarded_for"], bool):
            raise ValueError()
        # HA stores each network in this canonical form, so declared and stored values compare exactly.
        if not isinstance(proxies, list) or any(str(ipaddress.ip_network(proxy)) != proxy for proxy in proxies):
            raise ValueError()
        return document
    except (ValueError, TypeError, KeyError, AttributeError) as error:
        raise InvalidData("Invalid HTTP configuration.") from error


def validate_http(content):
    decode_http(content)


def decode(content):
    """The settings are one item with one field: they are tried together, so they change together."""
    settings = decode_http(content)
    return {"proxy": {"settings": settings}} if settings else {}


def encode(items):
    return json.dumps(items["proxy"]["settings"] if items else {}).encode()


def wanted(change, _secrets):
    return Proxy(change.item["settings"])


def fields(proxy):
    return {"settings": proxy.settings}


ITEMS = Items(decode, encode, item_changes, wanted, fields, (Proxy,), restarts=True)
DEFINITION = Section(FILE, validate_http, default=EMPTY, items=ITEMS)
