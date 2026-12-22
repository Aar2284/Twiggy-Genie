"""Chat session persistence and pending-action state helpers."""

from __future__ import annotations

import uuid
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from typing import Any

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import ChatMessage, ChatSession, LlmUsage, User
from app.schemas.chat import (
    ChatDeletedOut,
    ChatMessageOut,
    ChatSessionOut,
    ChatSessionSummary,
    ChatSessionsOut,
    ToolCallTrace,
)
from app.schemas.common import ApiError


@dataclass
class TurnStart:
    session_id: str
    message_id: str
    user_message_id: str
    pending_action: dict[str, Any] | None


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _parse_session_id(session_id: str) -> uuid.UUID:
    try:
        return uuid.UUID(str(session_id))
    except (ValueError, TypeError, AttributeError) as exc:
        raise ApiError("SESSION_NOT_FOUND", "Chat session not found", 404) from exc


async def start_turn(
    session: AsyncSession,
    user: User,
    session_id: str | None,
    message: str,
) -> TurnStart:
    now = _now()
    if session_id:
        chat_session = await session.scalar(
            select(ChatSession).where(
                ChatSession.id == _parse_session_id(session_id),
                ChatSession.user_id == user.id,
            )
        )
        if chat_session is None:
            raise ApiError("SESSION_NOT_FOUND", "Chat session not found", 404)
    else:
        chat_session = ChatSession(
            id=uuid.uuid4(),
            user_id=user.id,
            title=message.strip()[:80] or "New chat",
            pending_action=None,
            created_at=now,
            updated_at=now,
        )
        session.add(chat_session)
        await session.flush()

    user_message = ChatMessage(
        id=uuid.uuid4(),
        session_id=chat_session.id,
        role="user",
        content=message,
        tool_calls=None,
        created_at=now,
    )
    assistant_message = ChatMessage(
        id=uuid.uuid4(),
        session_id=chat_session.id,
        role="assistant",
        content="",
        tool_calls=None,
        created_at=now + timedelta(milliseconds=1),
    )
    session.add_all([user_message, assistant_message])
    chat_session.updated_at = now
    await session.flush()
    result = TurnStart(
        session_id=str(chat_session.id),
        message_id=str(assistant_message.id),
        user_message_id=str(user_message.id),
        pending_action=chat_session.pending_action,
    )
    await session.commit()
    return result


async def get_llm_history(
    session: AsyncSession,
    session_id: uuid.UUID,
    exclude_message_id: uuid.UUID,
    limit: int = 20,
) -> list[dict[str, str]]:
    rows = (
        (
            await session.execute(
                select(ChatMessage)
                .where(ChatMessage.session_id == session_id, ChatMessage.id != exclude_message_id)
                .order_by(ChatMessage.created_at.desc())
                .limit(limit)
            )
        )
        .scalars()
        .all()
    )
    history: list[dict[str, str]] = []
    for message in reversed(rows):
        if message.role == "assistant" and not (message.content or "").strip():
            continue
        history.append({"role": message.role, "content": message.content or ""})
    return history


async def finalize_turn(
    session: AsyncSession,
    *,
    user_id: uuid.UUID,
    session_id: uuid.UUID,
    assistant_message_id: uuid.UUID,
    content: str,
    trace: list[dict[str, Any]],
    pending_action: dict[str, Any] | None,
    prompt_tokens: int,
    completion_tokens: int,
    cost_usd: float,
    latency_ms: int,
    model: str,
) -> None:
    message = await session.get(ChatMessage, assistant_message_id)
    if message is not None:
        message.content = content
        message.tool_calls = trace or None
    chat_session = await session.get(ChatSession, session_id)
    if chat_session is not None:
        chat_session.pending_action = pending_action
        chat_session.updated_at = _now()
    session.add(
        LlmUsage(
            id=uuid.uuid4(),
            user_id=user_id,
            session_id=session_id,
            model=model,
            prompt_tokens=max(0, int(prompt_tokens)),
            completion_tokens=max(0, int(completion_tokens)),
            cost_usd=Decimal(str(round(max(0.0, cost_usd), 6))),
            latency_ms=max(0, int(latency_ms)),
        )
    )
    await session.commit()


def _summary(chat_session: ChatSession) -> ChatSessionSummary:
    return ChatSessionSummary(
        session_id=str(chat_session.id),
        title=chat_session.title,
        pending_action=chat_session.pending_action,
        created_at=chat_session.created_at,
        updated_at=chat_session.updated_at,
    )


async def list_sessions(session: AsyncSession, user: User) -> ChatSessionsOut:
    rows = (
        (
            await session.execute(
                select(ChatSession)
                .where(ChatSession.user_id == user.id)
                .order_by(ChatSession.updated_at.desc())
            )
        )
        .scalars()
        .all()
    )
    return ChatSessionsOut(sessions=[_summary(row) for row in rows])


async def _owned_session(session: AsyncSession, user: User, session_id: str) -> ChatSession:
    chat_session = await session.scalar(
        select(ChatSession).where(
            ChatSession.id == _parse_session_id(session_id),
            ChatSession.user_id == user.id,
        )
    )
    if chat_session is None:
        raise ApiError("SESSION_NOT_FOUND", "Chat session not found", 404)
    return chat_session


async def get_session(session: AsyncSession, user: User, session_id: str) -> ChatSessionOut:
    chat_session = await _owned_session(session, user, session_id)
    messages = (
        (
            await session.execute(
                select(ChatMessage)
                .where(ChatMessage.session_id == chat_session.id)
                .order_by(ChatMessage.created_at.asc())
            )
        )
        .scalars()
        .all()
    )
    summary = _summary(chat_session)
    return ChatSessionOut(
        **summary.model_dump(),
        messages=[
            ChatMessageOut(
                id=str(message.id),
                role=message.role,
                content=message.content or "",
                tool_calls=[
                    ToolCallTrace(**trace)
                    for trace in (message.tool_calls or [])
                    if isinstance(trace, dict)
                ],
                created_at=message.created_at,
            )
            for message in messages
        ],
    )


async def delete_session(session: AsyncSession, user: User, session_id: str) -> ChatDeletedOut:
    chat_session = await _owned_session(session, user, session_id)
    await session.execute(delete(ChatMessage).where(ChatMessage.session_id == chat_session.id))
    await session.delete(chat_session)
    await session.commit()
    return ChatDeletedOut(deleted=True)
