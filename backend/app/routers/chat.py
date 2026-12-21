"""Chat endpoints: SSE stream and session history."""

from __future__ import annotations

from fastapi import APIRouter, Depends
from fastapi.responses import StreamingResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.agent.loop import stream_chat_turn
from app.db import get_session
from app.models import User
from app.schemas.chat import (
    ChatDeletedOut,
    ChatRequest,
    ChatSessionOut,
    ChatSessionsOut,
)
from app.security import get_current_user
from app.services import chat as chat_service
from app.services.sse import NO_BUFFER_HEADERS

router = APIRouter(prefix="/api/chat", tags=["chat"])


@router.post("/stream")
async def chat_stream(
    payload: ChatRequest,
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
) -> StreamingResponse:
    turn = await chat_service.start_turn(session, user, payload.session_id, payload.message)
    return StreamingResponse(
        stream_chat_turn(
            user_id=user.id,
            session_id=turn.session_id,
            assistant_message_id=turn.message_id,
            user_message_id=turn.user_message_id,
            user_message=payload.message,
        ),
        media_type="text/event-stream",
        headers=NO_BUFFER_HEADERS,
    )


@router.get("/sessions", response_model=ChatSessionsOut)
async def list_sessions(
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
) -> ChatSessionsOut:
    return await chat_service.list_sessions(session, user)


@router.get("/sessions/{session_id}", response_model=ChatSessionOut)
async def get_session_detail(
    session_id: str,
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
) -> ChatSessionOut:
    return await chat_service.get_session(session, user, session_id)


@router.delete("/sessions/{session_id}", response_model=ChatDeletedOut)
async def delete_session(
    session_id: str,
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
) -> ChatDeletedOut:
    return await chat_service.delete_session(session, user, session_id)
