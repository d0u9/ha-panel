"""Validate invented contracts without Home Assistant, as the check command does before an installation."""

import contextlib
import io
import json
from pathlib import Path
import sys
import tempfile
from types import ModuleType
import unittest
from unittest.mock import patch

from support import YAML

ROOT = Path(__file__).resolve().parents[2]
package = ModuleType("contract_ha_panel")
package.__path__ = [str(ROOT / "integration/ha_panel")]
sys.modules[package.__name__] = package

with patch.dict(sys.modules, {"yaml": YAML}):
    from contract_ha_panel import check as command, contract, features  # noqa: E402

MAC = "02:00:00:00:00:0a"
REF = {"connection": ["mac", MAC]}
ACCOUNTS = {"alice": {"name": "Alice", "group": "owner"}, "bob": {"name": "Bob", "group": "user"}}
PASSWORDS = {"alice": "a-pass", "bob": "b-pass"}


class ContractTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.contract = Path(folder.name).resolve()
        self.section("accounts", "accounts.json", ACCOUNTS)
        self.credentials({"accounts": PASSWORDS})

    def section(self, name, document, content):
        path = contract.desired_folder(self.contract) / name / document
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(content if isinstance(content, str) else json.dumps(content))

    def credentials(self, groups):
        contract.credentials_file(self.contract).write_text(json.dumps(groups))

    def problems(self):
        return contract.check(self.contract)

    def test_the_smallest_contract_names_the_owner_and_its_password(self):
        self.assertEqual(self.problems(), [])
        # An export also has files beside the section folders.
        (contract.desired_folder(self.contract) / "secrets-required").write_text("accounts/alice")
        self.assertEqual(self.problems(), [])

    def test_every_section_may_be_declared(self):
        self.section("environment", "layout.json", (ROOT / "contracts/homedash/layout/valid/home.json").read_text())
        (contract.desired_folder(self.contract) / "environment/floorplan.svg").write_text("<svg/>")
        for name in ("areas", "labels", "entities", "scripts", "scenes"):
            self.section(name, features.DEFINITIONS[name].document, features.DEFINITIONS[name].default.decode())
        self.section("http", "http.json", {"proxy": {"use_x_forwarded_for": True, "trusted_proxies": ["192.0.2.0/24"]}})
        self.section("devices", "devices.json", {"example-board": {"ref": REF, "integration": "esphome", "encrypted": True}})
        self.section("integrations", "integrations.json", {"mqtt": {"broker/broker": "mqtt.example.com", "secrets": ["password"]}})
        self.section("automations", "automations.json", {"1": {"entry": json.dumps({"alias": "Example"})}})
        # A MAC names its secret in either case.
        self.credentials({"accounts": PASSWORDS, "esphome": {MAC.upper(): "key"}, "mqtt": {"password": "m-pass"}})
        self.assertEqual(self.problems(), [])
        self.assertEqual({path.name for path in contract.desired_folder(self.contract).iterdir()}, set(contract.DEFINITIONS))

    def test_the_example_is_valid_and_shows_every_section(self):
        example = ROOT / "contracts/example"
        self.assertEqual(contract.check(example), [])
        self.assertEqual({path.name for path in contract.desired_folder(example).iterdir()}, set(contract.DEFINITIONS))

    def test_accounts_must_name_exactly_one_owner(self):
        for accounts, found in (({"bob": ACCOUNTS["bob"]}, 0), ({"alice": ACCOUNTS["alice"], "bob": {"name": "Bob", "group": "owner"}}, 2), ({}, 0)):
            self.section("accounts", "accounts.json", accounts)
            self.assertEqual(self.problems(), [f"accounts: Exactly one account must have the group owner, found {found}."])
        self.section("accounts", "accounts.json", "null")
        self.assertEqual(self.problems(), ["accounts: The document declares no accounts."])

    def test_a_missing_required_section_and_an_unknown_one_are_refused(self):
        desired = contract.desired_folder(self.contract)
        (desired / "accounts").rename(desired / "acounts")
        self.assertEqual(self.problems(), ["accounts: This section is required.", "acounts: Unknown section."])

    def test_a_local_section_cannot_be_declared(self):
        self.assertEqual(set(features.DEFINITIONS) - set(contract.DEFINITIONS), {"views"})
        self.section("views", "table-views.json", {"columns": {}})
        self.assertEqual(self.problems(), ["views: Unknown section."])

    def test_every_invalid_section_is_named(self):
        self.section("http", "other.json", {})
        self.section("scenes", "scenes.json", {"1": {"entry": "[]"}})
        self.section("environment", "layout.json", (ROOT / "contracts/homedash/layout/valid/home.json").read_text())
        self.assertEqual(self.problems(), [
            "environment: Document must reference an allowed asset.",
            "http: Package has no document.",
            "scenes: Invalid YAML document shape.",
        ])

    def test_a_contract_in_the_old_format_is_refused(self):
        self.section("registry", "registry.json", {"areas": {}, "labels": {}, "devices": []})
        self.section("devices", "devices.json", {"esphome": [{"mac": MAC}]})
        self.section("automations", "automations.yaml", [{"id": "1", "alias": "Example"}])
        self.assertEqual(self.problems(), ["automations: Package has no document.", "devices: Invalid device configuration.", "registry: Unknown section."])

    def test_missing_secrets_are_named_and_never_quoted(self):
        self.section("devices", "devices.json", {"example-plug": {"ref": REF, "integration": "xiaomi_miio", "host": "192.0.2.20"}})
        self.credentials({"accounts": {"alice": "a-pass", "bob": ""}})
        self.assertEqual(self.problems(), ["credentials: accounts/bob is missing.", f"credentials: xiaomi_miio/{MAC} is missing."])
        contract.credentials_file(self.contract).write_text('{"accounts": "a-pass"')
        self.assertEqual(self.problems(), ["credentials: Credentials file is not JSON."])
        # A directory cannot be read as a file, also not by root.
        contract.credentials_file(self.contract).unlink()
        contract.credentials_file(self.contract).mkdir()
        self.assertEqual(self.problems(), ["credentials: Credentials file cannot be read: IsADirectoryError."])

    def test_a_folder_without_a_contract_is_refused(self):
        self.assertEqual(contract.check(self.contract / "missing"), ["The desired folder cannot be read: FileNotFoundError."])

    def test_the_command_ends_with_the_reasons(self):
        self.assertIsNone(command.main([str(self.contract)]))
        self.credentials({})
        with self.assertRaises(SystemExit) as ended:
            command.main([str(self.contract)])
        # Python prints a text exit code to standard error and ends with 1.
        self.assertEqual(ended.exception.code, "credentials: accounts/alice is missing.\ncredentials: accounts/bob is missing.")
        with self.assertRaises(SystemExit) as ended, contextlib.redirect_stderr(io.StringIO()):
            command.main([])
        self.assertEqual(ended.exception.code, 2)


if __name__ == "__main__":
    unittest.main()
