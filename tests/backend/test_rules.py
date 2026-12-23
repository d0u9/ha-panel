"""Keep the rules documents, the guards and the repository's text in step."""

from pathlib import Path
import re
import shutil
import sys
import tempfile
import tomllib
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

    def test_the_owners_the_table_names_exist_in_their_files(self):
        table = (ROOT / "docs/ownership.md").read_text()
        rows = re.findall(r"((?:`\w+`(?:, | and )?)+) in `((?:src|integration|scripts)/[\w./-]+\.\w+)`", table)
        owners = [(name, path) for names, path in rows for name in re.findall(r"\w+", names.replace(" and ", " "))]
        self.assertGreater(len(owners), 25)
        self.assertEqual([owner for owner in owners if not re.search(rf"\b{owner[0]}\b", (ROOT / owner[1]).read_text())], [])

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

    def test_the_tools_running_the_checks_are_the_projects_own(self):
        tools = ROOT / ".mise"
        self.assertTrue(Path(sys.base_prefix).resolve().is_relative_to(tools), "Run mise run check.")
        for tool in ("node", "npm", "python3"):
            self.assertTrue(Path(shutil.which(tool)).is_relative_to(tools), tool)
        for folder in (Path.home(), Path(tempfile.gettempdir())):
            self.assertTrue(folder.is_relative_to(tools), folder)
        # A mise outside the project reads mise.toml too, and would install tools it declares there.
        self.assertEqual(set(tomllib.loads((ROOT / "mise.toml").read_text())), {"tasks"})

    def test_scripts_and_workflows_reach_the_tools_through_bin_npm(self):
        files = [*(ROOT / "scripts").glob("*.sh"), *(ROOT / "dev").glob("*.sh"), *(ROOT / ".github/workflows").glob("*.yml")]
        outside = re.compile(r"(?<![\w/.-])(?:npm|npx|node|python3?|pip3?|corepack|mise) ")
        found = {f"{path.name}: {line.strip()}" for path in files for line in path.read_text().splitlines()
                 if outside.search(line) and not line.lstrip().startswith("#") and "docker exec" not in line}
        self.assertEqual(found, set())


if __name__ == "__main__":
    unittest.main()
