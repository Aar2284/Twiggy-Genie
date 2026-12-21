"""OpenAI-compatible streaming LLM client (text deltas, tool calls, usage)."""

from __future__ import annotations

from collections.abc import AsyncIterator
from dataclasses import dataclass, field
from typing import Any, Protocol

from openai import AsyncOpenAI

from app.config import settings
from app.schemas.common import ApiError


@dataclass
class ToolCallDelta:
    index: int
    id: str | None = None
    name: str | None = None
    arguments: str | None = None


@dataclass
class Usage:
    prompt_tokens: int = 0
    completion_tokens: int = 0
    total_tokens: int = 0


@dataclass
class StreamChunk:
    text: str = ""
    tool_call_deltas: list[ToolCallDelta] = field(default_factory=list)
    usage: Usage | None = None


class ChatProvider(Protocol):
    model_name: str

    def stream(
        self, messages: list[dict[str, Any]], tools: list[dict[str, Any]]
    ) -> AsyncIterator[StreamChunk]: ...


class OpenAICompatibleProvider:
    """Works with any OpenAI-compatible chat-completions provider (Groq, OpenRouter, Gemini compat)."""

    def __init__(self) -> None:
        if not settings.llm_api_key:
            raise ApiError("LLM_ERROR", "LLM_API_KEY is not configured on the server", 502)
        self.model_name = settings.llm_model
        self._client = AsyncOpenAI(
            api_key=settings.llm_api_key,
            base_url=settings.llm_base_url,
            timeout=45.0,
            max_retries=1,
        )

    async def stream(
        self, messages: list[dict[str, Any]], tools: list[dict[str, Any]]
    ) -> AsyncIterator[StreamChunk]:
        kwargs: dict[str, Any] = {
            "model": self.model_name,
            "messages": messages,
            "tools": tools,
            "tool_choice": "auto",
            "temperature": 0.2,
            "stream": True,
            "stream_options": {"include_usage": True},
        }
        try:
            stream = await self._client.chat.completions.create(**kwargs)
        except Exception as exc:
            if "stream_options" in str(exc).lower():
                kwargs.pop("stream_options", None)
                stream = await self._client.chat.completions.create(**kwargs)
            else:
                raise

        async for chunk in stream:
            choices = getattr(chunk, "choices", None) or []
            text = ""
            deltas: list[ToolCallDelta] = []
            if choices:
                delta = getattr(choices[0], "delta", None)
                if delta is not None:
                    text = getattr(delta, "content", None) or ""
                    for tool_call in getattr(delta, "tool_calls", None) or []:
                        function = getattr(tool_call, "function", None)
                        deltas.append(
                            ToolCallDelta(
                                index=getattr(tool_call, "index", 0) or 0,
                                id=getattr(tool_call, "id", None),
                                name=getattr(function, "name", None) if function is not None else None,
                                arguments=getattr(function, "arguments", None) if function is not None else None,
                            )
                        )
            usage = None
            raw_usage = getattr(chunk, "usage", None)
            if raw_usage is not None:
                usage = Usage(
                    prompt_tokens=getattr(raw_usage, "prompt_tokens", 0) or 0,
                    completion_tokens=getattr(raw_usage, "completion_tokens", 0) or 0,
                    total_tokens=getattr(raw_usage, "total_tokens", 0) or 0,
                )
            if text or deltas or usage is not None:
                yield StreamChunk(text=text, tool_call_deltas=deltas, usage=usage)


def get_provider() -> ChatProvider:
    return OpenAICompatibleProvider()
