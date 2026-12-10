import uuid
from datetime import datetime, timezone
from typing import Any

import httpx
from fastapi import APIRouter, Depends, Header, HTTPException, Query, Response, status
from sqlalchemy import and_, delete, func, or_, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import Principal, get_current_principal
from app.config import get_settings
from app.database import get_db
from app.models import Order, WhatsAppIntegration, WhatsAppMessage
from app.schemas import (
    WhatsAppConnectResponse,
    WhatsAppConnectionResponse,
    WhatsAppInboxResponse,
    WhatsAppImportRequest,
    WhatsAppImportResponse,
    WhatsAppMessageResponse,
    WhatsAppQrWebhook,
)

router = APIRouter(prefix="/api/v1")
settings = get_settings()


async def _service_request(method: str, path: str, json: dict[str, Any] | None = None) -> dict:
    url = f"{settings.whatsapp_service_url.rstrip('/')}{path}"
    headers = {"Authorization": f"Bearer {settings.whatsapp_service_token}"}
    try:
        async with httpx.AsyncClient(timeout=15) as client:
            response = await client.request(method, url, headers=headers, json=json)
            response.raise_for_status()
    except httpx.HTTPStatusError as exc:
        detail = "The WhatsApp session service rejected the request."
        try:
            service_detail = exc.response.json().get("detail")
            if isinstance(service_detail, str):
                detail = service_detail
        except ValueError:
            pass
        raise HTTPException(status_code=502, detail=detail) from exc
    except httpx.RequestError as exc:
        raise HTTPException(
            status_code=503,
            detail="The WhatsApp session service is unavailable.",
        ) from exc
    if response.status_code == 204:
        return {}
    try:
        return response.json()
    except ValueError as exc:
        raise HTTPException(
            status_code=502,
            detail="The WhatsApp session service returned invalid JSON.",
        ) from exc


def _connection_response(
    service: dict[str, Any],
    *,
    connected: bool,
) -> WhatsAppConnectionResponse:
    session_status = service.get("status", "disconnected")
    status_value = session_status if session_status in {
        "pending",
        "connected",
        "failed",
    } else "disconnected"
    last_synced_at = service.get("last_synced_at")
    if isinstance(last_synced_at, str):
        try:
            last_synced_at = datetime.fromisoformat(last_synced_at.replace("Z", "+00:00"))
        except ValueError:
            last_synced_at = None
    return WhatsAppConnectionResponse(
        connected=connected and status_value == "connected",
        status=status_value,
        qr_code=service.get("qr_code") if status_value == "pending" else None,
        phone_number=service.get("phone_number"),
        last_synced_at=last_synced_at,
        history_sync_status=service.get("history_sync_status", "not_started"),
        history_sync_progress=service.get("history_sync_progress"),
        history_message_count=service.get("history_message_count", 0),
    )


@router.get("/whatsapp/connection", response_model=WhatsAppConnectionResponse)
async def get_connection(
    principal: Principal = Depends(get_current_principal),
    db: AsyncSession = Depends(get_db),
) -> WhatsAppConnectionResponse:
    integration = await db.get(WhatsAppIntegration, principal.workspace_id)
    if integration is None:
        return WhatsAppConnectionResponse()
    service = await _service_request(
        "GET",
        f"/sessions/{principal.workspace_id}",
    )
    return _connection_response(service, connected=True)


@router.post(
    "/whatsapp/connection",
    response_model=WhatsAppConnectResponse,
    status_code=status.HTTP_201_CREATED,
)
async def connect(
    principal: Principal = Depends(get_current_principal),
    db: AsyncSession = Depends(get_db),
) -> WhatsAppConnectResponse:
    # Persist the integration before starting the socket. The WhatsApp service can
    # connect and send its webhook before its /start request has returned.
    integration = await db.get(WhatsAppIntegration, principal.workspace_id)
    if integration is None:
        integration = WhatsAppIntegration(workspace_id=principal.workspace_id)
        db.add(integration)
        await db.commit()

    service = await _service_request(
        "POST",
        f"/sessions/{principal.workspace_id}/start",
    )
    service_status = service.get("status", "pending")
    # A fast QR scan can make the webhook update the row before /start returns.
    # Do not let a stale "pending" response overwrite that newer state.
    if not (integration.status == "connected" and service_status == "pending"):
        integration.status = service_status
    if service.get("phone_number"):
        integration.phone_number = service["phone_number"]
    await db.commit()
    response = _connection_response(service, connected=True)
    return WhatsAppConnectResponse(
        connected=response.connected,
        status="connected" if response.connected else "pending",
        qr_code=response.qr_code,
        phone_number=response.phone_number,
        last_synced_at=response.last_synced_at,
        history_sync_status=response.history_sync_status,
        history_sync_progress=response.history_sync_progress,
        history_message_count=response.history_message_count,
    )


@router.post(
    "/whatsapp/connection/resync",
    response_model=WhatsAppConnectResponse,
    status_code=status.HTTP_201_CREATED,
)
async def resync_history(
    principal: Principal = Depends(get_current_principal),
    db: AsyncSession = Depends(get_db),
) -> WhatsAppConnectResponse:
    integration = await db.get(WhatsAppIntegration, principal.workspace_id)
    if integration is None:
        raise HTTPException(status_code=404, detail="WhatsApp connection not found.")
    service = await _service_request(
        "POST",
        f"/sessions/{principal.workspace_id}/resync",
    )
    integration.status = service.get("status", "pending")
    integration.phone_number = service.get("phone_number")
    await db.commit()
    response = _connection_response(service, connected=True)
    return WhatsAppConnectResponse(
        connected=response.connected,
        status="connected" if response.connected else "pending",
        qr_code=response.qr_code,
        phone_number=response.phone_number,
        last_synced_at=response.last_synced_at,
        history_sync_status=response.history_sync_status,
        history_sync_progress=response.history_sync_progress,
        history_message_count=response.history_message_count,
    )


@router.delete("/whatsapp/connection", status_code=status.HTTP_204_NO_CONTENT)
async def disconnect(
    principal: Principal = Depends(get_current_principal),
    db: AsyncSession = Depends(get_db),
) -> Response:
    integration = await db.get(WhatsAppIntegration, principal.workspace_id)
    if integration is None:
        return Response(status_code=status.HTTP_204_NO_CONTENT)
    await _service_request("DELETE", f"/sessions/{principal.workspace_id}")
    await db.execute(
        delete(WhatsAppMessage).where(WhatsAppMessage.workspace_id == principal.workspace_id)
    )
    await db.delete(integration)
    await db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/whatsapp/qr/webhook", status_code=status.HTTP_202_ACCEPTED)
async def receive_qr_webhook(
    payload: WhatsAppQrWebhook,
    authorization: str | None = Header(default=None),
    db: AsyncSession = Depends(get_db),
) -> dict[str, int]:
    expected = f"Bearer {settings.whatsapp_service_token}"
    if authorization != expected:
        raise HTTPException(status_code=401, detail="The WhatsApp session service token is invalid.")

    integration = await db.get(WhatsAppIntegration, payload.workspace_id)
    if integration is None:
        raise HTTPException(status_code=404, detail="WhatsApp connection not found.")
    if payload.status is not None:
        integration.status = payload.status
    if payload.phone_number is not None:
        integration.phone_number = payload.phone_number

    rows = [
        {
            "id": uuid.uuid4(),
            "workspace_id": payload.workspace_id,
            "external_message_id": message.message_id,
            "chat_id": message.chat_id,
            "chat_name": message.chat_name,
            "sender_id": message.sender_id,
            "sender_name": message.sender_name,
            "body": message.body,
            "received_at": message.received_at.astimezone(timezone.utc),
        }
        for message in payload.messages
    ]
    accepted = 0
    if rows:
        dialect = db.get_bind().dialect.name
        insert = sqlite_insert if dialect == "sqlite" else pg_insert
        for offset in range(0, len(rows), 200):
            statement = (
                insert(WhatsAppMessage)
                .values(rows[offset : offset + 200])
                .on_conflict_do_nothing(index_elements=["external_message_id"])
            )
            result = await db.execute(statement)
            accepted += result.rowcount or 0
        integration.last_synced_at = datetime.now(timezone.utc)
    await db.commit()
    return {"accepted": accepted}


@router.get("/whatsapp/messages", response_model=WhatsAppInboxResponse)
async def list_messages(
    limit: int = Query(default=50, ge=1, le=100),
    before_received_at: datetime | None = None,
    before_id: uuid.UUID | None = None,
    principal: Principal = Depends(get_current_principal),
    db: AsyncSession = Depends(get_db),
) -> WhatsAppInboxResponse:
    if (before_received_at is None) != (before_id is None):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Both message cursor fields are required.",
        )
    pending = (
        WhatsAppMessage.workspace_id == principal.workspace_id,
        WhatsAppMessage.imported_at.is_(None),
        WhatsAppMessage.dismissed_at.is_(None),
        WhatsAppMessage.body.is_not(None),
    )
    pending_count = await db.scalar(select(func.count(WhatsAppMessage.id)).where(*pending))
    statement = select(WhatsAppMessage).where(*pending)
    if before_received_at is not None and before_id is not None:
        statement = statement.where(
            or_(
                WhatsAppMessage.received_at < before_received_at,
                and_(
                    WhatsAppMessage.received_at == before_received_at,
                    WhatsAppMessage.id < before_id,
                ),
            )
        )
    result = await db.scalars(
        statement
        .order_by(WhatsAppMessage.received_at.desc(), WhatsAppMessage.id.desc())
        .limit(limit)
    )
    return WhatsAppInboxResponse(
        items=[
            WhatsAppMessageResponse(
                id=message.id,
                chat_name=message.chat_name,
                sender_name=message.sender_name or "WhatsApp contact",
                body=message.body or "",
                received_at=message.received_at,
            )
            for message in result
        ],
        pending_count=pending_count or 0,
    )


@router.delete("/whatsapp/messages/{message_id}", status_code=status.HTTP_204_NO_CONTENT)
async def dismiss_message(
    message_id: uuid.UUID,
    principal: Principal = Depends(get_current_principal),
    db: AsyncSession = Depends(get_db),
) -> Response:
    message = await db.scalar(
        select(WhatsAppMessage).where(
            WhatsAppMessage.id == message_id,
            WhatsAppMessage.workspace_id == principal.workspace_id,
            WhatsAppMessage.imported_at.is_(None),
            WhatsAppMessage.dismissed_at.is_(None),
        )
    )
    if message is None:
        raise HTTPException(status_code=404, detail="WhatsApp message not found.")
    message.body = None
    message.chat_id = None
    message.chat_name = None
    message.sender_id = None
    message.sender_name = None
    message.dismissed_at = datetime.now(timezone.utc)
    await db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/whatsapp/messages/import",
    response_model=WhatsAppImportResponse,
    status_code=status.HTTP_201_CREATED,
)
async def import_messages(
    payload: WhatsAppImportRequest,
    principal: Principal = Depends(get_current_principal),
    db: AsyncSession = Depends(get_db),
) -> WhatsAppImportResponse:
    ids = list(dict.fromkeys(item.message_id for item in payload.messages))
    result = await db.scalars(
        select(WhatsAppMessage)
        .where(
            WhatsAppMessage.id.in_(ids),
            WhatsAppMessage.workspace_id == principal.workspace_id,
            WhatsAppMessage.imported_at.is_(None),
            WhatsAppMessage.dismissed_at.is_(None),
            WhatsAppMessage.body.is_not(None),
        )
        .with_for_update()
    )
    messages = {message.id: message for message in result}
    if len(messages) != len(ids):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="One or more selected WhatsApp messages are no longer available.",
        )

    now = datetime.now(timezone.utc)
    for imported in payload.messages:
        message = messages[imported.message_id]
        db.add(
            Order(
                workspace_id=principal.workspace_id,
                person_name=imported.name,
                item_description=imported.item,
                amount_paisa=imported.amount * 100,
                paid=imported.paid,
            )
        )
        message.body = None
        message.chat_id = None
        message.chat_name = None
        message.sender_id = None
        message.sender_name = None
        message.imported_at = now

    await db.commit()
    return WhatsAppImportResponse(imported_count=len(payload.messages))
