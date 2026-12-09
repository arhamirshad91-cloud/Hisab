from fastmcp import FastMCP
from fastmcp.server.dependencies import get_http_headers
from sqlalchemy.ext.asyncio import AsyncSession

from app.agents.specialists import report_context
from app.auth import principal_from_authorization
from app.database import SessionLocal
from app.services.orders import list_workspace_orders

mcp = FastMCP("Hisab read-only order tools")


async def _authenticated_scope(db: AsyncSession):
    headers = get_http_headers(include={"authorization"})
    authorization = next(
        (value for key, value in headers.items() if key.lower() == "authorization"),
        None,
    )
    return await principal_from_authorization(authorization, db)


@mcp.tool
async def get_order_summary() -> dict[str, object]:
    """Get order, collected-payment, and outstanding-payment totals for the signed-in workspace."""
    async with SessionLocal() as db:
        principal = await _authenticated_scope(db)
        return await report_context(db, principal.workspace_id)


@mcp.tool
async def search_orders(
    query: str,
    limit: int = 25,
) -> list[dict[str, object]]:
    """Search the signed-in workspace's orders by person or item. This tool is read-only."""
    async with SessionLocal() as db:
        principal = await _authenticated_scope(db)
        orders = await list_workspace_orders(
            db, principal.workspace_id, search=query[:100], limit=max(1, min(limit, 100))
        )
        return [
            {
                "person": order.person_name,
                "item": order.item_description,
                "amount_pkr": order.amount_paisa // 100,
                "paid": order.paid,
            }
            for order in orders
        ]


@mcp.tool
async def list_unpaid_orders() -> list[dict[str, object]]:
    """List up to 100 unpaid orders for the signed-in workspace. This tool is read-only."""
    async with SessionLocal() as db:
        principal = await _authenticated_scope(db)
        orders = await list_workspace_orders(db, principal.workspace_id, paid=False, limit=100)
        return [
            {
                "person": order.person_name,
                "item": order.item_description,
                "amount_pkr": order.amount_paisa // 100,
            }
            for order in orders
        ]


if __name__ == "__main__":
    mcp.run(
        transport="http",
        host="0.0.0.0",
        port=8001,
        path="/mcp",
    )

