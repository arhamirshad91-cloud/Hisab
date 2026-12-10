import uuid

from sqlalchemy import case, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Order


async def list_workspace_orders(
    db: AsyncSession,
    workspace_id: uuid.UUID,
    *,
    search: str = "",
    paid: bool | None = None,
    limit: int = 100,
    offset: int = 0,
) -> list[Order]:
    statement = select(Order).where(Order.workspace_id == workspace_id)
    if search:
        pattern = f"%{search.strip()}%"
        statement = statement.where(
            Order.person_name.ilike(pattern) | Order.item_description.ilike(pattern)
        )
    if paid is not None:
        statement = statement.where(Order.paid.is_(paid))
    statement = statement.order_by(Order.created_at.desc(), Order.id).offset(offset).limit(limit)
    return list((await db.scalars(statement)).all())


async def get_order(db: AsyncSession, workspace_id: uuid.UUID, order_id: uuid.UUID) -> Order | None:
    statement = select(Order).where(Order.id == order_id, Order.workspace_id == workspace_id)
    return await db.scalar(statement)


async def get_workspace_summary(db: AsyncSession, workspace_id: uuid.UUID) -> dict[str, int]:
    amount = Order.amount_paisa
    row = (
        await db.execute(
            select(
                func.count(Order.id),
                func.coalesce(func.sum(case((Order.paid.is_(True), amount), else_=0)), 0),
                func.coalesce(func.sum(case((Order.paid.is_(False), amount), else_=0)), 0),
                func.coalesce(func.sum(case((Order.paid.is_(True), 1), else_=0)), 0),
                func.coalesce(func.sum(case((Order.paid.is_(False), 1), else_=0)), 0),
            ).where(Order.workspace_id == workspace_id)
        )
    ).one()
    return {
        "order_count": int(row[0]),
        "collected_pkr": int(row[1] // 100),
        "outstanding_pkr": int(row[2] // 100),
        "paid_count": int(row[3]),
        "unpaid_count": int(row[4]),
    }

