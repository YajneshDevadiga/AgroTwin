"""Agronomic AI Assistant chat and history endpoints."""

import uuid
from typing import Any

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, Field
from sqlalchemy import asc, desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user
from app.database.session import get_db
from app.models.ml import AssistantConversation, AssistantMessage
from app.models.user import User
from app.services.assistant_service import handle_assistant_message

router = APIRouter(prefix="/assistant", tags=["AI Assistant"])


class AssistantChatRequest(BaseModel):
    message: str = Field(min_length=2, max_length=2000)
    language: str = Field(default="en", max_length=16)
    farm_id: str | None = None
    farm_context: dict[str, Any] | None = None


def _parse_optional_uuid(raw_id: str | None) -> uuid.UUID | None:
    if not raw_id or not raw_id.strip():
        return None
    try:
        return uuid.UUID(raw_id.strip())
    except ValueError:
        return None


@router.post("/chat")
async def assistant_chat(
    payload: AssistantChatRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    return await handle_assistant_message(
        db=db,
        user_id=current_user.id,
        message=payload.message,
        language=payload.language,
        farm_id=_parse_optional_uuid(payload.farm_id),
        fallback_context=payload.farm_context,
    )


@router.get("/history")
async def assistant_history(
    farm_id: str | None = Query(default=None),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    parsed_farm_id = _parse_optional_uuid(farm_id)
    stmt = select(AssistantConversation).where(AssistantConversation.user_id == current_user.id)
    if parsed_farm_id:
        stmt = stmt.where(AssistantConversation.farm_id == parsed_farm_id)
    convo = await db.scalar(stmt.order_by(desc(AssistantConversation.updated_at)))
    if not convo:
        return {"conversation_id": None, "messages": []}

    msgs = (
        await db.scalars(
            select(AssistantMessage)
            .where(AssistantMessage.conversation_id == convo.id)
            .order_by(asc(AssistantMessage.created_at))
            .limit(60)
        )
    ).all()
    return {
        "conversation_id": str(convo.id),
        "messages": [
            {
                "id": str(m.id),
                "role": m.role,
                "content": m.content,
                "sources": m.sources_json or [],
                "created_at": m.created_at,
            }
            for m in msgs
        ],
    }
