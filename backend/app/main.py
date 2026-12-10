import csv
import io
import logging
import uuid
from contextlib import asynccontextmanager
from datetime import timezone

from fastapi import Depends, FastAPI, HTTPException, Query, Response, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.agents.supervisor import supervisor
from app.auth import Principal, create_access_token, get_current_principal, password_hash
from app.config import get_settings
from app.database import engine, get_db, get_session_factory
from app.models import Order, User, Workspace, WorkspaceMember
from app.schemas import (
    AuthResponse,
    ChatRequest,
    ChatResponse,
    LoginRequest,
    OrderBatch,
    OrderInput,
    OrderPatch,
    OrdersPageResponse,
    OrderResponse,
    RegisterRequest,
    SummaryResponse,
    UserResponse,
)
from app.services.orders import get_order, get_workspace_summary, list_workspace_orders
from app.whatsapp import router as whatsapp_router

logger = logging.getLogger(__name__)
settings = get_settings()


@asynccontextmanager
async def lifespan(_: FastAPI):
    yield
    await engine.dispose()


app = FastAPI(
    title="Hisab API",
    version="1.0.0",
    description="Workspace-scoped order-book API and read-only AI assistant.",
    lifespan=lifespan,
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PATCH", "DELETE"],
    allow_headers=["Authorization", "Content-Type", "Idempotency-Key"],
)
app.include_router(whatsapp_router)


@app.get("/health")
async def health() -> dict[str, str]:
    return {"status": "ok"}


@app.post("/api/v1/auth/register", response_model=AuthResponse, status_code=201)
async def register(
    payload: RegisterRequest,
    response: Response,
    db: AsyncSession = Depends(get_db),
) -> AuthResponse:
    email = str(payload.email).lower()
    existing = await db.scalar(select(User.id).where(User.email == email))
    if existing is not None:
        raise HTTPException(status_code=409, detail="An account with this email already exists.")

    user = User(
        email=email,
        display_name=payload.display_name,
        password_hash=password_hash.hash(payload.password),
    )
    workspace = Workspace(name=payload.workspace_name)
    db.add_all([user, workspace])
    await db.flush()
    db.add(WorkspaceMember(user_id=user.id, workspace_id=workspace.id, role="owner"))
    try:
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        raise HTTPException(status_code=409, detail="An account with this email already exists.") from exc
    await db.refresh(user)
    await db.refresh(workspace)
    auth = _auth_response(user, workspace)
    _set_auth_cookie(response, auth.access_token)
    return auth


@app.post("/api/v1/auth/login", response_model=AuthResponse)
async def login(
    payload: LoginRequest,
    response: Response,
    db: AsyncSession = Depends(get_db),
) -> AuthResponse:
    email = str(payload.email).lower()
    user = await db.scalar(select(User).where(User.email == email))
    if user is None or not password_hash.verify(payload.password, user.password_hash):
        raise HTTPException(status_code=401, detail="Email or password is incorrect.")

    membership = await db.scalar(
        select(WorkspaceMember)
        .where(WorkspaceMember.user_id == user.id)
        .order_by(WorkspaceMember.workspace_id)
        .limit(1)
    )
    if membership is None:
        raise HTTPException(status_code=403, detail="This account does not belong to a workspace.")
    workspace = await db.get(Workspace, membership.workspace_id)
    if workspace is None:
        raise HTTPException(status_code=403, detail="This account's workspace is unavailable.")
    auth = _auth_response(user, workspace)
    _set_auth_cookie(response, auth.access_token)
    return auth


@app.post("/api/v1/auth/logout", status_code=204)
async def logout(response: Response) -> Response:
    response.delete_cookie(
        key="hisab_access_token",
        path="/",
        httponly=True,
        secure=settings.environment.lower() == "production",
        samesite="strict",
    )
    # FastAPI returns this injected Response object directly. Set the status on
    # the object explicitly so browsers receive a valid 204 Set-Cookie response.
    response.status_code = status.HTTP_204_NO_CONTENT
    return response


@app.get("/api/v1/auth/me", response_model=UserResponse)
async def me(
    principal: Principal = Depends(get_current_principal),
    db: AsyncSession = Depends(get_db),
) -> UserResponse:
    user = await db.get(User, principal.user_id)
    workspace = await db.get(Workspace, principal.workspace_id)
    if user is None or workspace is None:
        raise HTTPException(status_code=401, detail="The account or workspace is unavailable.")
    return _user_response(user, workspace)


@app.get("/api/v1/orders", response_model=OrdersPageResponse)
async def list_orders(
    q: str = Query(default="", max_length=100),
    payment: str = Query(default="all", pattern="^(all|paid|unpaid)$"),
    limit: int = Query(default=100, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
    principal: Principal = Depends(get_current_principal),
    db: AsyncSession = Depends(get_db),
) -> OrdersPageResponse:
    paid = None if payment == "all" else payment == "paid"
    filters = [Order.workspace_id == principal.workspace_id]
    if q.strip():
        pattern = f"%{q.strip()}%"
        filters.append(Order.person_name.ilike(pattern) | Order.item_description.ilike(pattern))
    if paid is not None:
        filters.append(Order.paid.is_(paid))
    total = await db.scalar(select(func.count(Order.id)).where(*filters))
    orders = await list_workspace_orders(
        db, principal.workspace_id, search=q, paid=paid, limit=limit, offset=offset
    )
    return OrdersPageResponse(
        items=[_order_response(order) for order in orders],
        total=total or 0,
    )


@app.post("/api/v1/orders", response_model=OrderResponse, status_code=201)
async def create_order(
    payload: OrderInput,
    principal: Principal = Depends(get_current_principal),
    db: AsyncSession = Depends(get_db),
) -> OrderResponse:
    order = _new_order(payload, principal.workspace_id)
    db.add(order)
    await db.commit()
    await db.refresh(order)
    return _order_response(order)


@app.post("/api/v1/orders/bulk", response_model=list[OrderResponse], status_code=201)
async def create_orders(
    payload: OrderBatch,
    principal: Principal = Depends(get_current_principal),
    db: AsyncSession = Depends(get_db),
) -> list[OrderResponse]:
    orders = [_new_order(item, principal.workspace_id) for item in payload.orders]
    db.add_all(orders)
    await db.commit()
    for order in orders:
        await db.refresh(order)
    return [_order_response(order) for order in orders]


@app.patch("/api/v1/orders/{order_id}", response_model=OrderResponse)
async def update_order(
    order_id: uuid.UUID,
    payload: OrderPatch,
    principal: Principal = Depends(get_current_principal),
    db: AsyncSession = Depends(get_db),
) -> OrderResponse:
    order = await get_order(db, principal.workspace_id, order_id)
    if order is None:
        raise HTTPException(status_code=404, detail="Order not found.")
    changes = payload.model_dump(exclude_unset=True)
    if "name" in changes:
        order.person_name = changes["name"]
    if "item" in changes:
        order.item_description = changes["item"]
    if "amount" in changes:
        order.amount_paisa = changes["amount"] * 100
    if "paid" in changes:
        order.paid = changes["paid"]
    await db.commit()
    await db.refresh(order)
    return _order_response(order)


@app.delete("/api/v1/orders/{order_id}", status_code=204)
async def delete_order(
    order_id: uuid.UUID,
    principal: Principal = Depends(get_current_principal),
    db: AsyncSession = Depends(get_db),
) -> Response:
    order = await get_order(db, principal.workspace_id, order_id)
    if order is None:
        raise HTTPException(status_code=404, detail="Order not found.")
    await db.delete(order)
    await db.commit()
    return Response(status_code=204)


@app.get("/api/v1/summary", response_model=SummaryResponse)
async def get_summary(
    principal: Principal = Depends(get_current_principal),
    db: AsyncSession = Depends(get_db),
) -> SummaryResponse:
    summary = await get_workspace_summary(db, principal.workspace_id)
    return SummaryResponse(
        order_count=summary["order_count"],
        collected=summary["collected_pkr"],
        outstanding=summary["outstanding_pkr"],
        paid_count=summary["paid_count"],
        unpaid_count=summary["unpaid_count"],
    )


@app.get("/api/v1/orders.csv")
async def export_orders(
    principal: Principal = Depends(get_current_principal),
    session_factory: async_sessionmaker[AsyncSession] = Depends(get_session_factory),
) -> StreamingResponse:
    async def rows():
        yield _csv_line(["Person", "Order", "Amount (PKR)", "Payment", "Added"])
        offset = 0
        while True:
            async with session_factory() as export_db:
                orders = await list_workspace_orders(
                    export_db, principal.workspace_id, limit=1000, offset=offset
                )
            if not orders:
                break
            for order in orders:
                added = order.created_at
                if added is not None and added.tzinfo is None:
                    added = added.replace(tzinfo=timezone.utc)
                yield _csv_line(
                    [
                        _spreadsheet_safe(order.person_name),
                        _spreadsheet_safe(order.item_description),
                        order.amount_paisa // 100,
                        "Paid" if order.paid else "Unpaid",
                        added.isoformat() if added else "",
                    ]
                )
            offset += len(orders)

    return StreamingResponse(
        rows(),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="hisab-orders.csv"'},
    )


@app.post("/api/v1/chat", response_model=ChatResponse)
async def chat(
    payload: ChatRequest,
    principal: Principal = Depends(get_current_principal),
    db: AsyncSession = Depends(get_db),
) -> ChatResponse:
    history = [{"role": turn.role, "content": turn.content} for turn in payload.history]
    answer, agent = await supervisor.answer(
        db, principal.workspace_id, payload.message, history
    )
    return ChatResponse(answer=answer, agent=agent)


def _auth_response(user: User, workspace: Workspace) -> AuthResponse:
    return AuthResponse(
        access_token=create_access_token(user.id, workspace.id),
        user=_user_response(user, workspace),
    )


def _set_auth_cookie(response: Response, token: str) -> None:
    response.set_cookie(
        key="hisab_access_token",
        value=token,
        max_age=settings.access_token_minutes * 60,
        httponly=True,
        secure=settings.environment.lower() == "production",
        samesite="strict",
        path="/",
    )


def _user_response(user: User, workspace: Workspace) -> UserResponse:
    return UserResponse(
        id=user.id,
        email=user.email,
        display_name=user.display_name,
        workspace_id=workspace.id,
        workspace_name=workspace.name,
    )


def _new_order(payload: OrderInput, workspace_id: uuid.UUID) -> Order:
    return Order(
        workspace_id=workspace_id,
        person_name=payload.name,
        item_description=payload.item,
        amount_paisa=payload.amount * 100,
        paid=payload.paid,
    )


def _order_response(order: Order) -> OrderResponse:
    timestamp = order.created_at
    added = timestamp.strftime("%b %d, %I:%M %p") if timestamp else ""
    return OrderResponse(
        id=order.id,
        name=order.person_name,
        item=order.item_description,
        amount=order.amount_paisa // 100,
        paid=order.paid,
        added=added,
    )


def _spreadsheet_safe(value: str) -> str:
    if value.lstrip().startswith(("=", "+", "-", "@", "\t", "\r")):
        return "'" + value
    return value


def _csv_line(fields: list[object]) -> str:
    output = io.StringIO(newline="")
    csv.writer(output).writerow(fields)
    return output.getvalue()

