import json
import logging
import uuid
from typing import TypedDict

from fastapi import HTTPException
from langgraph.graph import END, START, StateGraph
from sqlalchemy.ext.asyncio import AsyncSession

from app.agents.provider import ai_is_configured, complete
from app.agents.specialists import answer_as_specialist

logger = logging.getLogger(__name__)
AGENTS = {"orders", "payments", "imports", "reports"}


class AssistantState(TypedDict, total=False):
    db: AsyncSession
    workspace_id: uuid.UUID
    message: str
    history: list[dict[str, str]]
    agent: str
    answer: str


class Supervisor:
    def __init__(self) -> None:
        graph = StateGraph(AssistantState)
        graph.add_node("supervisor", self._route_node)
        for agent in AGENTS:
            graph.add_node(agent, self._specialist_node)
        graph.add_edge(START, "supervisor")
        graph.add_conditional_edges(
            "supervisor",
            self._specialist_for_state,
            {agent: agent for agent in AGENTS},
        )
        for agent in AGENTS:
            graph.add_edge(agent, END)
        self.graph = graph.compile()

    async def route(self, message: str) -> str:
        if not ai_is_configured():
            return self._route_without_provider(message)
        routing = await complete(
            [
                {
                    "role": "system",
                    "content": (
                        "Route the user's Hisab order-book question to exactly one specialist. "
                        "Choose orders for people/items, payments for paid/unpaid/amounts owed, "
                        "imports for WhatsApp import help, or reports for summaries/trends. "
                        'Return only JSON: {"agent":"orders|payments|imports|reports"}.'
                    ),
                },
                {"role": "user", "content": message},
            ],
            json_mode=True,
        )
        try:
            selected = json.loads(routing)["agent"]
        except (json.JSONDecodeError, KeyError, TypeError) as exc:
            logger.warning("Supervisor returned an invalid agent selection.")
            raise HTTPException(
                status_code=502, detail="The AI supervisor returned an invalid routing decision."
            ) from exc
        if not isinstance(selected, str) or selected not in AGENTS:
            raise HTTPException(
                status_code=502, detail="The AI supervisor selected an unavailable specialist."
            )
        return selected

    @staticmethod
    def _route_without_provider(message: str) -> str:
        text = message.casefold()
        if any(term in text for term in ("import", "whatsapp", "chat", "qr", "sync")):
            return "imports"
        if any(term in text for term in ("unpaid", "paid", "owe", "owing", "payment", "balance", "collect")):
            return "payments"
        if any(term in text for term in ("summary", "report", "total", "trend", "how many", "count")):
            return "reports"
        return "orders"

    async def _route_node(self, state: AssistantState) -> dict[str, str]:
        return {"agent": await self.route(state["message"])}

    @staticmethod
    def _specialist_for_state(state: AssistantState) -> str:
        return state["agent"]

    async def _specialist_node(self, state: AssistantState) -> dict[str, str]:
        agent = state["agent"]
        answer = await answer_as_specialist(
            agent,
            state["db"],
            state["workspace_id"],
            state["message"],
            state.get("history", []),
        )
        return {"answer": answer}

    async def answer(
        self,
        db: AsyncSession,
        workspace_id: uuid.UUID,
        message: str,
        history: list[dict[str, str]],
    ) -> tuple[str, str]:
        result = await self.graph.ainvoke(
            {
                "db": db,
                "workspace_id": workspace_id,
                "message": message,
                "history": history,
            }
        )
        return result["answer"], result["agent"]


supervisor = Supervisor()

