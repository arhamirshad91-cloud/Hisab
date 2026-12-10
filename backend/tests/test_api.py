import uuid
from decimal import Decimal

import pytest
from fastapi import HTTPException
from httpx import AsyncClient

from app.agents.supervisor import Supervisor
from app.services.orders import get_workspace_summary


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
    assert "httponly" in response.headers["set-cookie"].lower()
    assert "samesite=strict" in response.headers["set-cookie"].lower()
    return response.json()


@pytest.mark.asyncio
async def test_workspace_orders_summary_and_filters(client: AsyncClient):
    session = await register(client, "ayesha@example.com")
    headers = {"Authorization": f"Bearer {session['access_token']}"}

    created = await client.post(
        "/api/v1/orders/bulk",
        headers=headers,
        json={
            "orders": [
                {"name": "Zara", "item": "Tomatoes", "amount": 300, "paid": True},
                {"name": "Bilal", "item": "Bread", "amount": 250, "paid": False},
            ]
        },
    )
    assert created.status_code == 201
    assert len(created.json()) == 2

    summary = await client.get("/api/v1/summary", headers=headers)
    assert summary.json() == {
        "order_count": 2,
        "paid_count": 1,
        "unpaid_count": 1,
        "collected": 300,
        "outstanding": 250,
    }

    unpaid = await client.get("/api/v1/orders?payment=unpaid", headers=headers)
    assert unpaid.json()["total"] == 1
    assert unpaid.json()["items"][0]["name"] == "Bilal"
    search = await client.get("/api/v1/orders?q=tomato", headers=headers)
    assert search.json()["total"] == 1
    assert search.json()["items"][0]["item"] == "Tomatoes"


@pytest.mark.asyncio
async def test_workspace_summary_normalizes_postgres_decimal_values():
    class FakeResult:
        def one(self):
            return (
                Decimal("2"),
                Decimal("30000"),
                Decimal("25000"),
                Decimal("1"),
                Decimal("1"),
            )

    class FakeDb:
        async def execute(self, _statement):
            return FakeResult()

    summary = await get_workspace_summary(FakeDb(), uuid.uuid4())
    assert summary == {
        "order_count": 2,
        "collected_pkr": 300,
        "outstanding_pkr": 250,
        "paid_count": 1,
        "unpaid_count": 1,
    }


@pytest.mark.asyncio
async def test_workspaces_cannot_read_or_change_each_others_orders(client: AsyncClient):
    first = await register(client, "first@example.com")
    first_headers = {"Authorization": f"Bearer {first['access_token']}"}
    order = await client.post(
        "/api/v1/orders",
        headers=first_headers,
        json={"name": "Zara", "item": "Tomatoes", "amount": 300},
    )
    second = await register(client, "second@example.com")
    second_headers = {"Authorization": f"Bearer {second['access_token']}"}

    assert (await client.get("/api/v1/orders", headers=second_headers)).json()["total"] == 0
    response = await client.patch(
        f"/api/v1/orders/{order.json()['id']}",
        headers=second_headers,
        json={"paid": True},
    )
    assert response.status_code == 404


@pytest.mark.asyncio
async def test_registration_requires_strong_password(client: AsyncClient):
    response = await client.post(
        "/api/v1/auth/register",
        json={"display_name": "Ayesha", "email": "weak@example.com", "password": "short"},
    )
    assert response.status_code == 422


@pytest.mark.asyncio
async def test_auth_cookie_and_csv_formula_protection(client: AsyncClient):
    session = await register(client, "export@example.com")
    assert client.cookies.get("hisab_access_token")

    account = await client.get("/api/v1/auth/me")
    assert account.status_code == 200
    assert account.json()["workspace_name"] == "Sunday market"

    created = await client.post(
        "/api/v1/orders",
        headers={"Authorization": f"Bearer {session['access_token']}"},
        json={"name": "=1+1", "item": "@SUM(A1:A2)", "amount": 10},
    )
    assert created.status_code == 201
    export = await client.get(
        "/api/v1/orders.csv",
        headers={"Authorization": f"Bearer {session['access_token']}"},
    )
    assert export.status_code == 200
    assert "'=1+1" in export.text
    assert "'@SUM(A1:A2)" in export.text

    logout = await client.post("/api/v1/auth/logout")
    assert logout.status_code == 204
    assert "max-age=0" in logout.headers["set-cookie"].lower()
    assert (await client.get("/api/v1/auth/me")).status_code == 401


@pytest.mark.asyncio
async def test_chat_uses_supervisor_and_does_not_require_live_model_in_test(
    client: AsyncClient, monkeypatch: pytest.MonkeyPatch
):
    async def answer(db, workspace_id, message, history):
        assert message == "Who is unpaid?"
        return "Bilal owes Rs 250.", "payments"

    monkeypatch.setattr("app.main.supervisor.answer", answer)
    session = await register(client, "chat@example.com")
    response = await client.post(
        "/api/v1/chat",
        headers={"Authorization": f"Bearer {session['access_token']}"},
        json={"message": "Who is unpaid?"},
    )
    assert response.status_code == 200
    assert response.json() == {"answer": "Bilal owes Rs 250.", "agent": "payments"}


@pytest.mark.asyncio
async def test_chat_has_workspace_scoped_fallback_without_ai_provider(
    client: AsyncClient, monkeypatch: pytest.MonkeyPatch
):
    monkeypatch.setattr("app.agents.supervisor.ai_is_configured", lambda: False)
    monkeypatch.setattr("app.agents.specialists.ai_is_configured", lambda: False)
    session = await register(client, "fallback-chat@example.com")
    response = await client.post(
        "/api/v1/chat",
        headers={"Authorization": f"Bearer {session['access_token']}"},
        json={"message": "Give me a summary"},
    )
    assert response.status_code == 200
    assert response.json() == {
        "answer": "This workspace has 0 orders: 0 paid and 0 unpaid. Collected: Rs 0. Outstanding: Rs 0.",
        "agent": "reports",
    }


@pytest.mark.asyncio
async def test_supervisor_routes_to_specialist_and_rejects_unknown_agents(
    monkeypatch: pytest.MonkeyPatch,
):
    # Exercise the provider-backed routing branch while the local dev setup
    # deliberately runs without an AI provider key.
    monkeypatch.setattr("app.agents.supervisor.ai_is_configured", lambda: True)

    async def route_to_payment(messages, json_mode=False):
        return '{"agent":"payments"}'

    monkeypatch.setattr("app.agents.supervisor.complete", route_to_payment)
    assert await Supervisor().route("Who still owes money?") == "payments"

    async def route_to_missing_agent(messages, json_mode=False):
        return '{"agent":"filesystem"}'

    monkeypatch.setattr("app.agents.supervisor.complete", route_to_missing_agent)
    with pytest.raises(HTTPException) as error:
        await Supervisor().route("Run an unknown action.")
    assert error.value.status_code == 502


@pytest.mark.asyncio
async def test_langgraph_supervisor_dispatches_to_selected_specialist(
    monkeypatch: pytest.MonkeyPatch,
):
    async def route_to_payment(self, message):
        assert message == "Who is unpaid?"
        return "payments"

    async def answer_as_payment(agent, db, workspace_id, message, history):
        assert agent == "payments"
        assert message == "Who is unpaid?"
        assert history == []
        return "Bilal owes Rs 250."

    monkeypatch.setattr(Supervisor, "route", route_to_payment)
    monkeypatch.setattr("app.agents.supervisor.answer_as_specialist", answer_as_payment)

    answer, specialist = await Supervisor().answer(
        db=None,
        workspace_id=uuid.uuid4(),
        message="Who is unpaid?",
        history=[],
    )
    assert answer == "Bilal owes Rs 250."
    assert specialist == "payments"

