"""Report desired configuration that Home Assistant has not fully applied as a Repairs issue."""

import json

from homeassistant.helpers import issue_registry

DOMAIN = "ha_panel"
UNAPPLIED = "unapplied"
DETAILS_LIMIT = 1000


def report_unapplied(hass, section, status):
    """Raise one issue per section while any object is missing or failed; clear it once all apply."""
    issue = f"{UNAPPLIED}_{section}"
    problems = {key: value for key, value in status.items() if value}
    if not problems:
        issue_registry.async_delete_issue(hass, DOMAIN, issue)
        return
    issue_registry.async_create_issue(
        hass,
        DOMAIN,
        issue,
        is_fixable=False,
        severity=issue_registry.IssueSeverity.WARNING,
        translation_key=UNAPPLIED,
        translation_placeholders={"section": section, "details": json.dumps(problems)[:DETAILS_LIMIT]},
    )
