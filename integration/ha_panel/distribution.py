"""Administrator-only, read-only access to n8n distribution contracts."""

from functools import partial

from aiohttp import ClientError, ClientTimeout

from .serving import Message, Refused


class N8nUnavailable(Exception):
    """n8n could not answer the request."""


class DistributionGateway:
    def __init__(self, session, settings, logger):
        self.session = session
        self.settings = settings
        self.logger = logger

    async def request(self, operation, block=None):
        if not self.settings:
            raise N8nUnavailable("n8n is not configured.")
        path = f"/webhook/hub/distribution/ha/{operation}"
        try:
            async with self.session.request(
                "GET" if block is None else "POST",
                self.settings["base_url"] + path,
                headers={"Authorization": f"Bearer {self.settings['token']}"},
                json=block, allow_redirects=False, timeout=ClientTimeout(total=10),
            ) as response:
                if response.status != 200 and not (operation == "validate" and response.status == 422):
                    raise N8nUnavailable("n8n refused the request.")
                # n8n's text webhook response can label a JSON body as text/html.
                result = await response.json(content_type=None)
                if not isinstance(result, dict):
                    raise N8nUnavailable("Invalid n8n response.")
                return result
        except (ClientError, TimeoutError, ValueError) as error:
            # Only the kind: the text can name the address, which stays in the backend.
            self.logger.info("n8n request failed", extra={"operation": operation, "error": type(error).__name__})
            raise N8nUnavailable("n8n is unavailable.") from error

    async def answer(self, operation, block=None):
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
