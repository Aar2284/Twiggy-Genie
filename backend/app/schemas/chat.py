"""Chat session and SSE payload schemas."""

from __future__ import annotations

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, Field


class ChatRequest(BaseModel):
    session_id: str | None = None
    message: str = Field(min_length=1, max_length=2000)


class ToolCallTrace(BaseModel):
    call_id: str
    name: str
    arguments: dict[str, Any]
    ok: bool
    duration_ms: int
    result_summary: str = ""


class ChatMessageOut(BaseModel):
    id: str
    role: Literal["user", "assistant"]
    content: str
    tool_calls: list[ToolCallTrace] = []
    created_at: datetime


class ChatSessionSummary(BaseModel):
    session_id: str
    title: str
    pending_action: dict[str, Any] | None
    created_at: datetime
    updated_at: datetime


class ChatSessionOut(ChatSessionSummary):
    messages: list[ChatMessageOut]


class ChatSessionsOut(BaseModel):
    sessions: list[ChatSessionSummary]


class ChatDeletedOut(BaseModel):
    deleted: bool = True
