import json
import logging
import uuid

from fastapi import HTTPException
from sqlalchemy.ext.asyncio import AsyncSession

from app.agents.provider import complete
from app.agents.specialists import answer_as_specialist

logger = logging.getLogger(__name__)
AGENTS = {"orders", "payments", "imports", "reports"}


class Supervisor:
    async def route(self, message: str) -> str:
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

    async def answer(
        self,
        db: AsyncSession,
        workspace_id: uuid.UUID,
        message: str,
        history: list[dict[str, str]],
    ) -> tuple[str, str]:
        agent = await self.route(message)
        answer = await answer_as_specialist(agent, db, workspace_id, message, history)
        return answer, agent


supervisor = Supervisor()

