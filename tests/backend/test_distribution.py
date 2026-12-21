"""Verify the Data Hub gateway's response handling."""

import importlib.util
from pathlib import Path
import sys
from types import SimpleNamespace
import unittest
from unittest.mock import AsyncMock, MagicMock, patch


def load_gateway(session):
    validation = SimpleNamespace(string=str, url=str)
    modules = {
        "aiohttp": SimpleNamespace(ClientError=RuntimeError, ClientTimeout=MagicMock()),
        "homeassistant": SimpleNamespace(),
        "homeassistant.components": SimpleNamespace(websocket_api=MagicMock()),
        "homeassistant.helpers": SimpleNamespace(config_validation=validation),
        "homeassistant.helpers.aiohttp_client": SimpleNamespace(async_get_clientsession=lambda hass: session),
        "voluptuous": SimpleNamespace(Schema=dict, Required=str, Invalid=ValueError),
    }
    path = Path(__file__).resolve().parents[2] / "integration/ha_panel/distribution.py"
    spec = importlib.util.spec_from_file_location("test_distribution_gateway", path)
    gateway = importlib.util.module_from_spec(spec)
    with patch.dict(sys.modules, modules):
        spec.loader.exec_module(gateway)
    return gateway


class DistributionGatewayTest(unittest.IsolatedAsyncioTestCase):
    async def test_decodes_json_from_text_webhook_response(self):
        response = SimpleNamespace(status=200, json=AsyncMock(return_value={"status": "declared"}))
        session = MagicMock()
        session.request.return_value.__aenter__.return_value = response
        gateway = load_gateway(session)
        client = gateway.DistributionGateway(None, {"base_url": "http://example.test", "token": "example"})

        self.assertEqual(await client.request("status"), {"status": "declared"})
        response.json.assert_awaited_once_with(content_type=None)

        response.json.return_value = "Not a JSON object"
        with self.assertRaises(gateway.HubUnavailable):
            await client.request("status")
