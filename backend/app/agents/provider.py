import logging
from typing import Any

import httpx
from fastapi import HTTPException, status

from app.config import get_settings

logger = logging.getLogger(__name__)


def ai_is_configured() -> bool:
    settings = get_settings()
    return bool(settings.ai_api_key.strip() and settings.ai_model.strip())


async def complete(messages: list[dict[str, str]], *, json_mode: bool = False) -> str:
    settings = get_settings()
    if not settings.ai_api_key.strip() or not settings.ai_model.strip():
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="AI is not configured. Set AI_API_KEY and AI_MODEL on the backend.",
        )

    payload: dict[str, Any] = {"model": settings.ai_model, "messages": messages, "temperature": 0.2}
    if json_mode:
        payload["response_format"] = {"type": "json_object"}
    try:
        async with httpx.AsyncClient(timeout=settings.ai_timeout_seconds) as client:
            response = await client.post(
                f"{settings.ai_base_url.rstrip('/')}/chat/completions",
                headers={"Authorization": f"Bearer {settings.ai_api_key}"},
                json=payload,
            )
            response.raise_for_status()
            body = response.json()
    except httpx.HTTPError as exc:
        logger.error("Configured AI provider request failed (%s).", type(exc).__name__)
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="The configured AI provider could not complete this request.",
        ) from exc
    except ValueError as exc:
        logger.error("Configured AI provider returned malformed JSON.")
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="The configured AI provider returned an invalid response.",
        ) from exc

    try:
        content = body["choices"][0]["message"]["content"]
    except (KeyError, IndexError, TypeError) as exc:
        logger.error("Configured AI provider returned an unsupported response shape.")
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="The configured AI provider returned an invalid response.",
        ) from exc
    if not isinstance(content, str) or not content.strip():
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="The configured AI provider returned an empty response.",
        )
    return content.strip()

