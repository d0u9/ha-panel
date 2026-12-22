"""Report a Home Assistant release series this panel release was not tested on."""

import json
from pathlib import Path

from homeassistant.const import __version__ as HA_VERSION
from homeassistant.helpers import issue_registry

from .issues import DOMAIN

TESTED_FILE = Path(__file__).resolve().parents[1] / "tested.json"
ISSUE = "untested_version"


def release_series(version):
    """Return the YYYY.M series of a Home Assistant version such as 2026.12.2 or 2027.1.0b1."""
    return ".".join(version.split(".")[:2])


async def check_release(hass):
    """Raise a Repairs warning on an untested series; clear it once the series is tested."""
    tested = await hass.async_add_executor_job(lambda: json.loads(TESTED_FILE.read_text())["homeassistant"])
    if release_series(HA_VERSION) in tested:
        issue_registry.async_delete_issue(hass, DOMAIN, ISSUE)
        return
    issue_registry.async_create_issue(
        hass,
        DOMAIN,
        ISSUE,
        is_fixable=False,
        severity=issue_registry.IssueSeverity.WARNING,
        translation_key=ISSUE,
        translation_placeholders={"version": HA_VERSION, "tested": ", ".join(tested)},
    )
