"""Report desired configuration that Home Assistant has not fully applied as a Repairs issue."""

import json

from homeassistant.helpers import issue_registry

DOMAIN = "ha_panel"
UNAPPLIED = "unapplied"
DETAILS_LIMIT = 1000


def report_unapplied(hass, section, status):
    """Raise one issue per section while any object failed; clear it once none does.

    A declared object HA does not have yet ("missing") is waiting, not failing: after a fresh install HA
    discovers devices over time, and ha_panel applies their settings when they appear. It raises no issue.
    """
    report_issue(hass, UNAPPLIED, section, status["failures"])


def report_issue(hass, kind, section, failures):
    issue = f"{kind}_{section}"
    if not failures:
        issue_registry.async_delete_issue(hass, DOMAIN, issue)
        return
    issue_registry.async_create_issue(
        hass,
        DOMAIN,
        issue,
        is_fixable=False,
        severity=issue_registry.IssueSeverity.WARNING,
        translation_key=kind,
        translation_placeholders={"section": section, "details": json.dumps({"failures": failures})[:DETAILS_LIMIT]},
    )


def report_conflicts(hass, statuses):
    for section, state in statuses.items():
        report_issue(hass, "read", section, [{"error": state["error"]}] if state.get("error") else [])
        report_issue(hass, "conflict", section, [{"versions": len(state["conflicts"])}] if state["conflicts"] else [])
