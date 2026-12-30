"""Helpers the backend tests share."""

from functools import partial
import importlib
import io
import json
from pathlib import Path
import sys
import tempfile
from types import ModuleType, SimpleNamespace
import unittest
from unittest.mock import AsyncMock, Mock, patch
import zipfile


def module(name, **fields):
    result = ModuleType(name)
    result.__dict__.update(fields)
    return result


# A home is running unless a test says otherwise.
CORE = module("homeassistant.core", CoreState=SimpleNamespace(running="running"))


# The home's clock always shows the same time.
UTIL = module("homeassistant.util", dt=SimpleNamespace(utc_from_timestamp=lambda seconds: seconds, as_local=lambda _: SimpleNamespace(strftime=lambda _format: "2026-01-02 03:04")))


def read_yaml(content):
    """JSON is YAML too; here a line that begins with # is a comment."""
    text = content.decode() if isinstance(content, bytes) else content
    return json.loads("\n".join(line for line in text.splitlines() if not line.startswith("#")) or "null")


# Home Assistant's image brings the real module.
YAML = module("yaml", load=lambda content, Loader: read_yaml(content), dump=lambda value, **_: json.dumps(value), SafeLoader=None, SafeDumper=None, YAMLError=ValueError)


# A kind of object an invented home has none of.
SILENT = SimpleNamespace(listen=lambda _hass, _run: [], ensure=AsyncMock(return_value=None), look=AsyncMock(return_value=None), drop=AsyncMock(return_value=None),
                         after_onboarding=False, belongings=None, unfinished=None)


class ContractCase(unittest.IsolatedAsyncioTestCase):
    """Drives one change-driven section from an invented contract, through the store, to an invented home.

    A test sets panel (the loaded modules and Home), hass and issues, and may override written().
    """

    section = document = runner = None

    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name).resolve()
        self.contract = self.root / "contract"
        self.logger = Mock()
        (self.contract / "desired" / self.section).mkdir(parents=True)

    def definition(self):
        return self.panel.section.DEFINITION

    def definitions(self):
        """The sections the store has; a test may bring what its own section refers to."""
        return {self.section: self.definition()}

    def declare(self, document, secrets=None):
        (self.contract / "desired" / self.section / self.document).write_text(json.dumps(document))
        (self.contract / "credentials.json").write_text(json.dumps({self.section: secrets or {}}))

    async def start(self, contract=True, owner="existing", saved=True, paused=False):
        """Start the panel: a new store over the same files, as after a restart."""
        if self.runner:
            # Home Assistant stopped in order; it saved everything.
            await self.runner.record_saved()
        self.issues.reset_mock()
        self.store = self.panel.store.PanelStore(self.root / "data", self.definitions())
        secrets = partial(self.panel.credentials.read_secret, self.contract / "credentials.json")
        pending = self.panel.reconcile.reconcile(self.contract if contract else None, self.store, owner)
        self.store.create_record()
        self.runner = self.panel.run.run(pending, self.panel.Home(self.hass), self.store, secrets, {"retry_seconds": 60, "save_seconds": 30, "paused": paused}, self.logger)
        self.addCleanup(self.runner.retry_timer.update, False)
        await self.runner.attempt()
        if saved:
            await self.runner.record_saved()

    def problems(self):
        """What the last attempt reported for the section."""
        return self.runner.reported.get(self.section, [])

    def stored(self):
        return json.loads(self.store.read(self.section, self.document)[0])

    def preserved(self):
        """The documents kept in .conflicts, as text."""
        found = []
        for version in self.store.conflict_versions(self.section):
            with zipfile.ZipFile(io.BytesIO(self.store.export_conflict(self.section, version))) as archive:
                found.append(archive.read(f"{self.section}/{self.document}").decode())
        return found


def load_panel(section, modules):
    """Import the layer and the modules a section passes through, over stubbed Home Assistant modules."""
    modules["homeassistant.const"].EVENT_HOMEASSISTANT_CLOSE = "close"
    modules["homeassistant.core"] = CORE
    modules["homeassistant.helpers.event"] = module("homeassistant.helpers.event", async_call_later=Mock())
    modules["homeassistant.util"] = UTIL
    name = next(name for name in modules if "." not in name and name.endswith("ha_panel"))
    # No section switches an entity.
    modules[f"{name}.ha.switches"] = Mock(KINDS={})
    with patch.dict(sys.modules, modules | {"yaml": YAML}):
        loaded = {part: importlib.import_module(f"{name}.{part}") for part in ("reconcile", "run", "store", "credentials", "wanted", "items", "missing", "conflicts", "registry_policy", "import_export")}
        loaded |= {part: importlib.import_module(f"{name}.ha.{part}") for part in ("entities", "registries")}
        loaded["ha"] = importlib.import_module(f"{name}.ha")
        home = importlib.import_module(f"{name}.ha.home")
        for kind in ("ConnectedDevice", "Device", "Area", "Label"):
            # A device's section follows all of these, though a test may bring only some; the others say nothing.
            home.KINDS.setdefault(getattr(loaded["wanted"], kind), SILENT)
        return SimpleNamespace(Home=home.Home, section=importlib.import_module(f"{name}.{section}"), **loaded)
