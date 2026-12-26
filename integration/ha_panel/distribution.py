"""Administrator-only, read-only access to n8n distribution contracts."""

from functools import partial

from aiohttp import ClientError, ClientTimeout

from .serving import Message, Refused


class N8nUnavailable(Exception):
    """n8n could not answer the request."""


class DistributionGateway:
    def __init__(self, open_session, settings, timeout_seconds):
        # Opened when used: Home Assistant cannot open its session without a network, and the panel starts without one.
        self.open_session = open_session
        self.settings = settings
        self.timeout_seconds = timeout_seconds

    async def request(self, operation, block=None):
        if not self.settings:
            raise N8nUnavailable("n8n is not configured.")
        path = f"/webhook/hub/distribution/ha/{operation}"
        try:
            async with self.open_session().request(
                "GET" if block is None else "POST",
                self.settings["base_url"] + path,
                headers={"Authorization": f"Bearer {self.settings['token']}"},
                json=block, allow_redirects=False, timeout=ClientTimeout(total=self.timeout_seconds),
            ) as response:
                if response.status != 200 and not (operation == "validate" and response.status == 422):
                    raise N8nUnavailable("n8n refused the request.")
                # n8n's text webhook response can label a JSON body as text/html.
                result = await response.json(content_type=None)
                if not isinstance(result, dict):
                    raise N8nUnavailable("Invalid n8n response.")
                return result
        except (ClientError, OSError, ValueError) as error:
            # Only the kind: the text can name the address, which stays in the backend.
            raise N8nUnavailable(f"n8n is unavailable: {type(error).__name__}.") from error

    async def answer(self, operation, _caller, block=None):
        try:
            return await self.request(operation, block)
        except N8nUnavailable as error:
            raise Refused("n8n_unavailable", str(error)) from error

    def offers(self):
        return (
            Message("ha_panel/distribution_schema", partial(self.answer, "schema")),
            Message("ha_panel/distribution_validate", partial(self.answer, "validate"), {"block": dict}),
            Message("ha_panel/distribution_status", partial(self.answer, "status")),
        )
