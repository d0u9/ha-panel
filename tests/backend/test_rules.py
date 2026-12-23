"""Keep the rules documents, the guards and the repository's text in step."""

from pathlib import Path
import re
import unittest

ROOT = Path(__file__).resolve().parents[2]
RULES = ("AGENTS.md", "docs/ownership.md")
OWN = ("src", "integration", "tests", "scripts", "dev", "docs", "examples", ".github")
TEXT = {".ts", ".tsx", ".css", ".json", ".py", ".sh", ".mjs", ".md", ".yaml", ".yml", ".html"}
# Letters of any script but Latin; symbols and punctuation are no language.
OTHER_SCRIPT = re.compile("[\u0370-\u1fff\u2e80-\ud7ff\uf900-\ufdff\uff66-\uffdc]")


def documented(pattern):
    return {path for name in RULES for path in re.findall(pattern, (ROOT / name).read_text())}


class RulesTest(unittest.TestCase):
    def test_every_file_the_rules_name_exists(self):
        named = documented(r"`((?:src|integration|tests|dev|scripts|docs|contracts)/[\w./-]+)`")
        self.assertGreater(len(named), 40)
        self.assertEqual({path for path in named if not (ROOT / path).exists()}, set())

    def test_every_guard_is_in_the_inventory(self):
        tests = {str(path.relative_to(ROOT)) for pattern in ("tests/guards*.ts", "tests/backend/test_guards.py", "tests/backend/test_rules.py") for path in ROOT.glob(pattern)}
        self.assertEqual(tests - set(re.findall(r"`(tests/[\w./-]+)`", (ROOT / "docs/ownership.md").read_text())), set())

    def test_repository_text_is_english(self):
        files = [path for folder in OWN for path in (ROOT / folder).rglob("*") if path.suffix in TEXT] + [ROOT / "AGENTS.md"]
        self.assertEqual({str(path.relative_to(ROOT)) for path in files if OTHER_SCRIPT.search(path.read_text())}, set())

    def test_shell_scripts_write_through_their_output_module(self):
        found = {f"{path.name}: {line.strip()}" for folder in ("scripts", "dev") for path in (ROOT / folder).rglob("*.sh") if path.name != "output.sh"
                 for line in path.read_text().splitlines() if re.match(r"\s*(echo|printf)\b", line) and not re.search(r"> \"\$\w+/", line)}
        self.assertEqual(found, set())


if __name__ == "__main__":
    unittest.main()
