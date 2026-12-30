"""Keep Home Assistant behind integration/ha_panel/ha/."""

import ast
from pathlib import Path
import re
import unittest

ROOT = Path(__file__).resolve().parents[2] / "integration/ha_panel"
LAYER = ROOT / "ha"
# Home Assistant calls the entry point; nothing else outside the layer knows it.
ENTRY_POINT = {"__init__.py"}
# Every write, move and deletion of a file goes through the store's atomic, conditional functions.
FILE_OWNER = {"store.py"}
FILE_EFFECTS = {"write_bytes", "write_text", "unlink", "rename", "replace", "rmdir", "mkdir", "touch", "symlink_to", "mkstemp", "remove", "rmtree",
                "hardlink_to", "makedirs", "removedirs", "truncate", "copyfile", "copy2", "copytree", "move", "extract", "extractall"}
PROCESS_STARTS = {"system", "popen", "create_subprocess_exec", "create_subprocess_shell", "posix_spawn", "fork"}
DIAGNOSTIC_MODULES = {"logging", "sys", "warnings"}
MAX_LINES = 60
# The functions that exchange data between the phases, as docs/project.md fixes them.
HANDOFF = {
    ("contract.py", "check"): ["contract"],
    ("onboard.py", "onboard"): ["contract", "home", "settings"],
    ("reconcile.py", "reconcile"): ["contract", "store", "owner"],
    ("run.py", "run"): ["pending", "home", "store", "secrets", "settings", "logger"],
    ("items.py", "item_changes"): ["before", "after"],
}
STARTUP = {"check", "contract", "import_export", "onboard", "reconcile"}
# Sections applied change by change; they only compute.
CHANGE_DRIVEN = {"accounts.py", "registry_policy.py", "http_policy.py", "entity_policy.py", "devices.py", "integrations.py", "native_yaml.py"}
# What the layer may know of the panel: the terms the panel states its needs in.
PANEL_TERMS = {"serving", "wanted"}
# The panel's terms and mechanisms, which every other module may build on.
LOWEST = ("merge.py", "retry.py", "serving.py", "wanted.py")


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


def nodes(kind):
    for path in ROOT.rglob("*.py"):
        yield from ((path, node) for node in ast.walk(ast.parse(path.read_text())) if isinstance(node, kind))


def calls():
    return nodes(ast.Call)


def functions():
    return nodes((ast.FunctionDef, ast.AsyncFunctionDef))


class GuardTest(unittest.TestCase):
    def test_only_the_layer_knows_home_assistant(self):
        found = {str(path.relative_to(ROOT)) for path in ROOT.rglob("*.py") if LAYER not in path.parents and knows_home_assistant(path)}
        self.assertEqual(found, ENTRY_POINT)

    def test_the_layer_knows_only_the_panel_terms(self):
        found = {name for path in LAYER.rglob("*.py") for level, name in imports(path) if level > 1}
        self.assertLessEqual(found, PANEL_TERMS)

    def test_only_the_entry_point_chooses_the_logging_library(self):
        found = {str(path.relative_to(ROOT)) for path in ROOT.rglob("*.py")
                 if any(level == 0 and name.split(".")[0] in DIAGNOSTIC_MODULES for level, name in imports(path))}
        self.assertEqual(found, ENTRY_POINT)
        self.assertEqual({path.name for path, call in calls() if isinstance(call.func, ast.Name) and call.func.id == "print"}, set())

    def test_only_the_store_changes_files_and_nothing_starts_a_process(self):
        # Of the functions named replace, only str.replace takes two arguments without belonging to os.
        found = {path.name for path, call in calls() if isinstance(call.func, ast.Attribute) and call.func.attr in FILE_EFFECTS
                 and not (call.func.attr == "replace" and len(call.args) > 1 and getattr(call.func.value, "id", "") != "os")}
        found |= {path.name for path, call in calls() if getattr(call.func, "id", "") == "open"}
        self.assertEqual(found, FILE_OWNER)
        self.assertEqual({path.name for path in ROOT.rglob("*.py") if any(name == "subprocess" for _, name in imports(path))}, set())
        self.assertEqual({path.name for path, call in calls() if getattr(call.func, "attr", "") in PROCESS_STARTS}, set())

    def test_the_store_names_no_feature(self):
        # The example contract has every section; test_contract.py keeps it complete.
        sections = {path.name for path in (ROOT.parents[1] / "contracts/example/desired").iterdir() if path.is_dir()}
        for path in ROOT.glob("*.py"):
            sections |= set(re.findall(r'^SECTION = "([^"]+)"', path.read_text(), re.M))
        self.assertGreaterEqual(sections, {"areas", "labels", "devices", "entities", "automations", "scripts", "scenes"})
        source = (ROOT / "store.py").read_text()
        self.assertEqual({name for name in sections if f'"{name}"' in source}, set())
        self.assertEqual({name for level, name in imports(ROOT / "store.py") if level}, set())

    def test_the_lowest_modules_import_nothing_of_the_panel(self):
        self.assertEqual({(name, imported) for name in LOWEST for level, imported in imports(ROOT / name) if level}, set())
        self.assertEqual(set(imports(ROOT / "merge.py")), set())

    def test_no_absolute_host_path_in_the_code(self):
        found = {(path.name, node.value) for path in ROOT.rglob("*.py") for node in ast.walk(ast.parse(path.read_text()))
                 if isinstance(node, ast.Constant) and isinstance(node.value, str) and re.match(r"/(config|srv|home|Users|var|opt|etc|tmp)/", node.value)}
        self.assertEqual(found, set())

    def test_the_handoff_functions_are_fixed(self):
        found = {(path.name, node.name): [argument.arg for argument in node.args.args] for path, node in functions()
                 if path.parent == ROOT and (path.name, node.name) in HANDOFF}
        self.assertEqual(found, HANDOFF)

    def test_runtime_never_imports_startup(self):
        runtime = {path.name for path in ROOT.glob("*.py")} - ENTRY_POINT - {f"{name}.py" for name in STARTUP}
        found = {name for name in runtime for level, imported in imports(ROOT / name) if level and imported in STARTUP}
        self.assertEqual(found, set())

    def test_only_the_onboarding_module_knows_the_steps_and_requests(self):
        found = {str(path.relative_to(ROOT)) for path in ROOT.rglob("*.py") if re.search(r"api/onboarding|core_config|async_create_access_token", path.read_text())}
        self.assertEqual(found, {"ha/onboarding.py"})

    def test_a_change_driven_section_neither_watches_nor_retries(self):
        self.assertEqual(CHANGE_DRIVEN, {path.name for path in ROOT.glob("*.py") if "items=ITEMS" in path.read_text()})
        for name in CHANGE_DRIVEN:
            self.assertEqual({imported for _, imported in imports(ROOT / name)} & {"asyncio", "retry"}, set())
            self.assertNotIn(".watch(", (ROOT / name).read_text())

    def test_functions_stay_short(self):
        found = {f"{path.name}:{node.name}" for path, node in functions() if node.end_lineno - node.lineno >= MAX_LINES}
        self.assertEqual(found, set())

    def test_no_function_body_is_written_twice(self):
        bodies = {}
        for path, node in functions():
            if len(node.body) > 1:
                bodies.setdefault(ast.dump(ast.Module(node.body, [])), []).append(f"{path.name}:{node.name}")
        self.assertEqual([names for names in bodies.values() if len(names) > 1], [])


if __name__ == "__main__":
    unittest.main()
