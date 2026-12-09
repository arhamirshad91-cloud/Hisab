import pytest
from fastmcp import Client

from app.mcp_server import mcp


@pytest.mark.asyncio
async def test_mcp_exposes_only_read_tools():
    async with Client(mcp) as client:
        tools = await client.list_tools()

    assert {tool.name for tool in tools} == {
        "get_order_summary",
        "search_orders",
        "list_unpaid_orders",
    }
