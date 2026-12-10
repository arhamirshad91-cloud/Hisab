import pytest
from httpx import AsyncClient

from app.whatsapp import _service_request


async def register(client: AsyncClient, email: str) -> dict:
    response = await client.post(
        "/api/v1/auth/register",
        json={
            "display_name": "Ayesha Khan",
            "email": email,
            "password": "a-long-test-password",
            "workspace_name": "Sunday market",
        },
    )
    assert response.status_code == 201
    return response.json()


@pytest.mark.asyncio
async def test_qr_connection_starts_and_polls_session(client: AsyncClient, monkeypatch):
    session = await register(client, "qr-owner@example.com")
    auth = {"Authorization": f"Bearer {session['access_token']}"}
    calls = []

    async def fake_service_request(method: str, path: str, json=None):
        calls.append((method, path))
        if method == "POST":
            return {"status": "pending", "qr_code": "data:image/png;base64,qr"}
        return {
            "status": "connected",
            "phone_number": "923001234567",
            "last_synced_at": "2026-12-10T01:00:00Z",
        }

    monkeypatch.setattr("app.whatsapp._service_request", fake_service_request)

    started = await client.post("/api/v1/whatsapp/connection", headers=auth)
    assert started.status_code == 201
    assert started.json()["status"] == "pending"
    assert started.json()["qr_code"] == "data:image/png;base64,qr"

    polled = await client.get("/api/v1/whatsapp/connection", headers=auth)
    assert polled.status_code == 200
    assert polled.json()["connected"] is True
    assert polled.json()["phone_number"] == "923001234567"
    assert calls == [
        ("POST", f"/sessions/{session['user']['workspace_id']}/start"),
        ("GET", f"/sessions/{session['user']['workspace_id']}"),
    ]

    resynced = await client.post("/api/v1/whatsapp/connection/resync", headers=auth)
    assert resynced.status_code == 201
    assert resynced.json()["history_sync_status"] == "not_started"
    assert calls[-1] == ("POST", f"/sessions/{session['user']['workspace_id']}/resync")


@pytest.mark.asyncio
async def test_qr_webhook_deduplicates_and_imports_messages(client: AsyncClient, monkeypatch):
    session = await register(client, "qr-import@example.com")
    auth = {"Authorization": f"Bearer {session['access_token']}"}

    async def fake_service_request(method: str, path: str, json=None):
        return {"status": "pending", "qr_code": "data:image/png;base64,qr"}

    monkeypatch.setattr("app.whatsapp._service_request", fake_service_request)
    await client.post("/api/v1/whatsapp/connection", headers=auth)

    message = {
        "message_id": "qr-message-1",
        "sender_id": "923001234567",
        "sender_name": "Zara Ahmed",
        "chat_id": "120363000000000000@g.us",
        "chat_name": "Sunday market",
        "body": "2 kg tamatar le ana, Rs 300",
        "received_at": "2026-12-10T01:00:00Z",
    }
    callback = {
        "workspace_id": session["user"]["workspace_id"],
        "status": "connected",
        "phone_number": "923009999999",
        "messages": [
            message,
            {
                **message,
                "message_id": "qr-message-older",
                "body": "bread for tonight",
                "received_at": "2026-12-09T01:00:00Z",
            },
        ],
    }
    service_auth = {"Authorization": "Bearer development-only-whatsapp-service-token"}
    received = await client.post(
        "/api/v1/whatsapp/qr/webhook",
        headers=service_auth,
        json=callback,
    )
    assert received.status_code == 202
    assert received.json() == {"accepted": 2}

    duplicate = await client.post(
        "/api/v1/whatsapp/qr/webhook",
        headers=service_auth,
        json=callback,
    )
    assert duplicate.json() == {"accepted": 0}

    inbox = await client.get("/api/v1/whatsapp/messages", headers=auth)
    pending = inbox.json()["items"][0]
    assert pending["sender_name"] == "Zara Ahmed"
    assert pending["chat_name"] == "Sunday market"
    assert pending["body"] == message["body"]
    older_page = await client.get(
        "/api/v1/whatsapp/messages",
        params={
            "limit": 1,
            "before_received_at": pending["received_at"],
            "before_id": pending["id"],
        },
        headers=auth,
    )
    assert older_page.status_code == 200
    assert older_page.json()["items"][0]["body"] == "bread for tonight"

    imported = await client.post(
        "/api/v1/whatsapp/messages/import",
        headers=auth,
        json={
            "messages": [
                {
                    "message_id": pending["id"],
                    "name": "Zara Ahmed",
                    "item": "2 kg tamatar",
                    "amount": 300,
                    "paid": False,
                }
            ]
        },
    )
    assert imported.status_code == 201
    assert (await client.get("/api/v1/orders", headers=auth)).json()["total"] == 1


@pytest.mark.asyncio
async def test_qr_webhook_requires_service_token_and_workspace(client: AsyncClient):
    session = await register(client, "qr-security@example.com")
    unauthorized = await client.post(
        "/api/v1/whatsapp/qr/webhook",
        json={
            "workspace_id": session["user"]["workspace_id"],
            "messages": [],
        },
    )
    assert unauthorized.status_code == 401

    missing_workspace = await client.post(
        "/api/v1/whatsapp/qr/webhook",
        headers={"Authorization": "Bearer development-only-whatsapp-service-token"},
        json={
            "workspace_id": session["user"]["workspace_id"],
            "messages": [],
        },
    )
    assert missing_workspace.status_code == 404


@pytest.mark.asyncio
async def test_qr_disconnect_clears_session_and_inbox(client: AsyncClient, monkeypatch):
    session = await register(client, "qr-disconnect@example.com")
    auth = {"Authorization": f"Bearer {session['access_token']}"}
    calls = []

    async def fake_service_request(method: str, path: str, json=None):
        calls.append((method, path))
        return {"status": "pending", "qr_code": "data:image/png;base64,qr"}

    monkeypatch.setattr("app.whatsapp._service_request", fake_service_request)
    await client.post("/api/v1/whatsapp/connection", headers=auth)

    deleted = await client.delete("/api/v1/whatsapp/connection", headers=auth)
    assert deleted.status_code == 204
    assert calls[-1] == ("DELETE", f"/sessions/{session['user']['workspace_id']}")
    assert (await client.get("/api/v1/whatsapp/connection", headers=auth)).json() == {
        "connected": False,
        "status": "disconnected",
        "qr_code": None,
        "phone_number": None,
        "last_synced_at": None,
        "history_sync_status": "not_started",
        "history_sync_progress": None,
        "history_message_count": 0,
    }


@pytest.mark.asyncio
async def test_service_request_accepts_empty_204(monkeypatch):
    class FakeResponse:
        status_code = 204

        def raise_for_status(self):
            pass

        def json(self):
            raise ValueError("No JSON content")

    class FakeClient:
        def __init__(self, **_kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *_args):
            pass

        async def request(self, *_args, **_kwargs):
            return FakeResponse()

    monkeypatch.setattr("app.whatsapp.httpx.AsyncClient", FakeClient)
    assert await _service_request("DELETE", "/sessions/test") == {}
