"""Keep Home Assistant behind integration/ha_panel/ha/."""

import ast
from pathlib import Path
import re
import unittest

ROOT = Path(__file__).resolve().parents[2] / "integration/ha_panel"
LAYER = ROOT / "ha"
# Modules not moved behind the layer yet. This list only shrinks. __init__.py stays: HA calls it.
NOT_MOVED = {
    "__init__.py", "accounts.py", "api.py", "compat.py", "devices.py", "distribution.py", "entity_policy.py",
    "esphome_adapter.py", "flows.py", "generic_adapter.py", "http_policy.py", "integrations.py",
    "miio_adapter.py", "mqtt_adapter.py", "native_yaml.py", "retry.py", "users.py",
}
# What the layer may know of the panel: the terms the panel states its needs in.
PANEL_TERMS = {"wanted"}


def imports(path):
    """Yield (level, module) for every import; `from . import a` yields a."""
    for node in ast.walk(ast.parse(path.read_text())):
        if isinstance(node, ast.Import):
            yield from ((0, alias.name) for alias in node.names)
        elif isinstance(node, ast.ImportFrom):
            yield from ((node.level, name) for name in ([node.module] if node.module else [alias.name for alias in node.names]))


def knows_home_assistant(path):
    return bool(re.search(r"\bhass\b", path.read_text())) or any(
        name.split(".")[0] in ("homeassistant", "voluptuous") for level, name in imports(path) if level == 0)


class GuardTest(unittest.TestCase):
    def test_only_the_layer_knows_home_assistant(self):
        found = {str(path.relative_to(ROOT)) for path in ROOT.rglob("*.py") if LAYER not in path.parents and knows_home_assistant(path)}
        self.assertEqual(found, NOT_MOVED)

    def test_the_layer_knows_only_the_panel_terms(self):
        found = {name for path in LAYER.rglob("*.py") for level, name in imports(path) if level > 1}
        self.assertLessEqual(found, PANEL_TERMS)


if __name__ == "__main__":
    unittest.main()
