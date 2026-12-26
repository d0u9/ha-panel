"""Raise and clear the panel's Repairs issues."""

from homeassistant.helpers import issue_registry

DOMAIN = "ha_panel"
UNAPPLIED = "unapplied"
DETAILS_LIMIT = 1000
# Where the fix of kept copies finds what reads and deletes them.
KEPT_COPIES = "ha_panel_kept_copies"


def as_list(failures):
    """One Markdown list line per failure; what does not fit is counted, never cut in the middle."""
    lines, length = [], 0
    for failure in failures:
        line = "- " + ": ".join(str(failure[part]).replace("\n", " ") for part in ("item", "error") if failure.get(part))
        length += len(line) + 1
        if length > DETAILS_LIMIT and lines:
            return "\n".join([*lines, f"- … +{len(failures) - len(lines)}"])
        lines.append(line)
    return "\n".join(lines)


def report_issue(hass, kind, section, failures, about=None, fix=None):
    """Raise one issue per kind and section while any object failed; clear it once none does.

    A declared object HA does not have yet is waiting, not failing: after a fresh install HA discovers
    devices over time, and ha_panel applies their settings when they appear. It is not reported here.
    about has more texts for the kind's message. With fix, what its fix needs, the issue can be resolved in Repairs.
    Every signed-in user can read an issue, its texts and data included.
    """
    issue = f"{kind}_{section}"
    if not failures:
        issue_registry.async_delete_issue(hass, DOMAIN, issue)
        return
    issue_registry.async_create_issue(
        hass,
        DOMAIN,
        issue,
        data=fix,
        is_fixable=fix is not None,
        severity=issue_registry.IssueSeverity.WARNING,
        translation_key=kind,
        translation_placeholders={"section": section, "details": as_list(failures)} | (about or {}),
    )
