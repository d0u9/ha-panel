"""Check that a log record shows its fields."""

from pathlib import Path
import sys
from types import ModuleType
import unittest

package = ModuleType("fields_ha_panel")
package.__path__ = [str(Path(__file__).resolve().parents[2] / "integration/ha_panel")]
sys.modules[package.__name__] = package

from fields_ha_panel.log_fields import with_fields  # noqa: E402


class LogFieldsTest(unittest.TestCase):
    def test_fields_follow_the_message(self):
        self.assertEqual(with_fields("Section not applied", {"section": "http", "error": "Invalid"}), "Section not applied: section=http, error=Invalid")
        self.assertEqual(with_fields("Applied", None), "Applied")


if __name__ == "__main__":
    unittest.main()
