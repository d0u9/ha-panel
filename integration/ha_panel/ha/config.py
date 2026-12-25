"""The panel's settings block in Home Assistant's YAML configuration."""

from urllib.parse import urlsplit

from homeassistant.helpers import config_validation as cv
import voluptuous as vol

from .issues import DOMAIN


def n8n_url(value):
    url = urlsplit(cv.url(value))
    if url.scheme not in ("http", "https") or url.username or url.password or url.query or url.fragment:
        raise vol.Invalid("n8n URL must use HTTP(S) without credentials, query, or fragment.")
    return value.rstrip("/")


CONFIG_SCHEMA = vol.Schema(
    {DOMAIN: vol.Schema({
        vol.Required("title"): cv.string,
        # Home Assistant drops an empty mapping from a package, so an empty table arrives as none.
        vol.Optional("users", default={}): {cv.string: [cv.string]},
        vol.Optional("n8n"): vol.Schema({vol.Required("base_url"): n8n_url, vol.Required("token"): cv.string}),
        vol.Optional("contract"): cv.string,
    })},
    extra=vol.ALLOW_EXTRA,
)
