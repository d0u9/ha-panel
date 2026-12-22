"""Show administrators the sections that cannot be read or have preserved versions."""


def report_conflicts(home, statuses):
    for section, state in statuses.items():
        home.report(section, [{"error": state["error"]}] if state.get("error") else [], "read")
        home.report(section, [{"versions": len(state["conflicts"])}] if state["conflicts"] else [], "conflict")
