"""Tell which Home Assistant release this is, and report one this panel release was not tested on."""

import json
from pathlib import Path

from homeassistant.const import __version__ as HA_VERSION
from homeassistant.helpers import issue_registry

from ..wanted import Release
from .issues import DOMAIN

TESTED_FILE = Path(__file__).resolve().parents[1] / "tested.json"
# Working on such a release, and paused on it until an administrator accepts it.
UNTESTED, PAUSED = "untested_version", "paused_version"
# Where the fix of the second finds what to call.
ACCEPT = "ha_panel_accept_release"


def release_series(version):
    """Return the YYYY.M series of a Home Assistant version such as 2026.12.2 or 2027.1.0b1."""
    return ".".join(version.split(".")[:2])


async def read_release(hass):
    tested = await hass.async_add_executor_job(lambda: json.loads(TESTED_FILE.read_text())["homeassistant"])
    return Release(release_series(HA_VERSION), tuple(tested))


def report_release(hass, release, paused):
    """Raise the one Repairs warning that fits, and clear what does not."""
    wanted = None if release.known else PAUSED if paused else UNTESTED
    for issue in {UNTESTED, PAUSED} - {wanted}:
        issue_registry.async_delete_issue(hass, DOMAIN, issue)
    if wanted:
        issue_registry.async_create_issue(
            hass,
            DOMAIN,
            wanted,
            is_fixable=paused,
            severity=issue_registry.IssueSeverity.WARNING,
            translation_key=wanted,
            translation_placeholders={"version": HA_VERSION, "tested": ", ".join(release.tested)},
        )
