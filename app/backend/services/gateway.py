"""Generic client for Atoms gateway tools (e.g. ``trigger.create_job``)."""

import os

from mcp import ClientSession
from mcp.client.streamable_http import streamablehttp_client


class GatewayError(Exception):
    """Any failed gateway call. `code` is the tool's error code (e.g. provider_error), or "" when the gateway could not
    be reached or refused the keys (HTTP 401/403)."""

    def __init__(self, message: str, code: str = ""):
        super().__init__(message)
        self.code = code


async def call_gateway(tool: str, arguments: dict) -> dict:
    """Call one gateway tool, e.g. "trigger.create_job", with the app's runtime keys. Raises GatewayError on any failure."""
    connection_keys = [v for k, v in os.environ.items() if k.startswith("FUNCSEAUGW_") and k.endswith("_CONNECTION_KEY")]
    try:
        headers = {
            "X-Funcsea-Token": os.environ["FUNCSEAUGW_KONG_TOKEN"],
            "Authorization": f"Bearer {os.environ['FUNCSEAUGW_RT_KEY']}",
            "X-Funcsea-Connection-Key": ",".join(connection_keys),
        }
        async with streamablehttp_client(os.environ["FUNCSEAUGW_BASE_URL"].rstrip("/") + "/mcp", headers=headers) as (r, w, _):
            async with ClientSession(r, w) as session:
                await session.initialize()
                result = await session.call_tool(tool, arguments)
    except Exception as error:  # an HTTP 401/403 or network failure surfaces as an ExceptionGroup
        raise GatewayError(f"{tool}: gateway unavailable ({error!r})") from error
    if result.isError:
        details = result.structuredContent or {}
        raise GatewayError(f"{tool} failed: {details.get('message') or details}", details.get("code", ""))
    return result.structuredContent
