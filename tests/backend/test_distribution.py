"""Verify n8n gateway's response handling."""

import importlib
from pathlib import Path
import sys
from types import ModuleType, SimpleNamespace
import unittest
from unittest.mock import AsyncMock, MagicMock, patch

ROOT = Path(__file__).resolve().parents[2] / "integration/ha_panel"


def load_gateway():
    package = ModuleType("test_distribution_package")
    package.__path__ = [str(ROOT)]
    modules = {
        package.__name__: package,
        "aiohttp": SimpleNamespace(ClientError=RuntimeError, ClientTimeout=MagicMock()),
    }
    with patch.dict(sys.modules, modules):
        return importlib.import_module("test_distribution_package.distribution")


class DistributionGatewayTest(unittest.IsolatedAsyncioTestCase):
    async def test_decodes_json_from_text_webhook_response(self):
        response = SimpleNamespace(status=200, json=AsyncMock(return_value={"status": "declared"}))
        session = MagicMock()
        session.request.return_value.__aenter__.return_value = response
        gateway = load_gateway()
        client = gateway.DistributionGateway(lambda: session, {"base_url": "http://example.test", "token": "example"}, 10)

        self.assertEqual(await client.request("status"), {"status": "declared"})
        response.json.assert_awaited_once_with(content_type=None)

        response.json.return_value = "Not a JSON object"
        with self.assertRaises(gateway.N8nUnavailable):
            await client.request("status")
        session.request.side_effect = RuntimeError("http://example.test refused")
        with self.assertRaises(gateway.Refused) as refused:
            await client.answer("status", None)
        self.assertEqual(str(refused.exception), "n8n is unavailable: RuntimeError.")
        with self.assertRaises(gateway.Refused) as refused:
            await gateway.DistributionGateway(lambda: session, None, 10).answer("status", None)
        self.assertEqual((refused.exception.code, str(refused.exception)), ("n8n_unavailable", "n8n is not configured."))

    async def test_without_a_network_only_the_request_fails(self):
        gateway = load_gateway()
        client = gateway.DistributionGateway(MagicMock(side_effect=OSError(19, "No such device")), {"base_url": "http://example.test", "token": "example"}, 10)
        with self.assertRaises(gateway.Refused):
            await client.answer("status", None)
