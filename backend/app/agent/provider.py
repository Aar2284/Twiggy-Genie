"""OpenAI-compatible streaming LLM client with retries and provider fallback."""

from __future__ import annotations

import asyncio
import logging
from collections.abc import AsyncIterator
from dataclasses import dataclass, field
from typing import Any, Protocol

from openai import AsyncOpenAI

from app.config import settings
from app.schemas.common import ApiError

logger = logging.getLogger(__name__)


@dataclass
class ToolCallDelta:
    index: int
    id: str | None = None
    name: str | None = None
    arguments: str | None = None
    extra_content: dict[str, Any] | None = None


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


def _is_retryable(exc: Exception) -> bool:
    status_code = getattr(exc, "status_code", None)
    if status_code in (408, 409, 425, 429, 500, 502, 503, 504):
        return True
    name = type(exc).__name__.lower()
    if "timeout" in name or "connection" in name:
        return True
    text = str(exc).lower()
    return "overloaded" in text or "rate limit" in text or "temporarily" in text


class OpenAICompatibleProvider:
    """Works with any OpenAI-compatible chat-completions provider (Z.AI, Gemini compat, OpenRouter, ...)."""

    def __init__(
        self,
        *,
        api_key: str | None = None,
        base_url: str | None = None,
        model_name: str | None = None,
        extra_body: dict[str, Any] | None = None,
    ) -> None:
        using_primary_settings = api_key is None and base_url is None and model_name is None
        key = settings.llm_api_key if api_key is None else api_key
        base = settings.llm_base_url if base_url is None else base_url
        model = settings.llm_model if model_name is None else model_name
        if extra_body is not None:
            self._extra_body = extra_body
        elif using_primary_settings:
            self._extra_body = dict(settings.llm_extra_body or {})
        else:
            self._extra_body = {}
        if not key:
            raise ApiError("LLM_ERROR", "LLM_API_KEY is not configured on the server", 502)
        self.model_name = model
        self._supports_thought_signature = "generativelanguage.googleapis.com" in base.lower()
        self._client = AsyncOpenAI(
            api_key=key,
            base_url=base,
            timeout=settings.llm_timeout_seconds,
            max_retries=0,
        )

    def _prepare_messages(self, messages: list[dict[str, Any]]) -> list[dict[str, Any]]:
        if self._supports_thought_signature:
            return messages
        cleaned: list[dict[str, Any]] = []
        for message in messages:
            tool_calls = message.get("tool_calls")
            if not tool_calls:
                cleaned.append(message)
                continue
            cloned = dict(message)
            cloned["tool_calls"] = [
                {key: value for key, value in call.items() if key != "extra_content"}
                for call in tool_calls
            ]
            cleaned.append(cloned)
        return cleaned

    async def _create_stream(self, messages: list[dict[str, Any]], tools: list[dict[str, Any]]) -> Any:
        kwargs: dict[str, Any] = {
            "model": self.model_name,
            "messages": self._prepare_messages(messages),
            "tools": tools,
            "tool_choice": "auto",
            "temperature": 0.2,
            "stream": True,
            "stream_options": {"include_usage": True},
        }
        if self._extra_body:
            kwargs["extra_body"] = self._extra_body
        try:
            return await self._client.chat.completions.create(**kwargs)
        except Exception as exc:
            if "stream_options" in str(exc).lower():
                kwargs.pop("stream_options", None)
                return await self._client.chat.completions.create(**kwargs)
            raise

    @staticmethod
    def _convert(chunk: Any) -> StreamChunk | None:
        choices = getattr(chunk, "choices", None) or []
        text = ""
        deltas: list[ToolCallDelta] = []
        if choices:
            delta = getattr(choices[0], "delta", None)
            if delta is not None:
                text = getattr(delta, "content", None) or ""
                for tool_call in getattr(delta, "tool_calls", None) or []:
                    function = getattr(tool_call, "function", None)
                    extra_content = getattr(tool_call, "extra_content", None)
                    if extra_content is not None and hasattr(extra_content, "model_dump"):
                        extra_content = extra_content.model_dump(mode="json")
                    deltas.append(
                        ToolCallDelta(
                            index=getattr(tool_call, "index", 0) or 0,
                            id=getattr(tool_call, "id", None),
                            name=getattr(function, "name", None) if function is not None else None,
                            arguments=getattr(function, "arguments", None) if function is not None else None,
                            extra_content=extra_content if isinstance(extra_content, dict) else None,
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
            return StreamChunk(text=text, tool_call_deltas=deltas, usage=usage)
        return None

    async def stream(
        self, messages: list[dict[str, Any]], tools: list[dict[str, Any]]
    ) -> AsyncIterator[StreamChunk]:
        attempts = max(1, settings.llm_max_attempts)
        last_exc: Exception | None = None
        for attempt in range(attempts):
            got_chunk = False
            try:
                stream = await self._create_stream(messages, tools)
                async for raw_chunk in stream:
                    converted = self._convert(raw_chunk)
                    if converted is None:
                        continue
                    got_chunk = True
                    yield converted
                return
            except Exception as exc:
                last_exc = exc
                if got_chunk or attempt >= attempts - 1 or not _is_retryable(exc):
                    raise
                delay = settings.llm_retry_backoff_seconds * (2**attempt)
                logger.warning(
                    "LLM provider %s transient failure (%s); retrying in %.2fs",
                    self.model_name,
                    type(exc).__name__,
                    delay,
                )
                await asyncio.sleep(delay)
        if last_exc is not None:
            raise last_exc


class FallbackChatProvider:
    """Try the primary provider; if it fails before emitting any chunk, try the fallback."""

    def __init__(self, providers: list[ChatProvider]) -> None:
        self._providers = providers
        self.model_name = providers[0].model_name if providers else settings.llm_model

    async def stream(
        self, messages: list[dict[str, Any]], tools: list[dict[str, Any]]
    ) -> AsyncIterator[StreamChunk]:
        last_exc: Exception | None = None
        for provider in self._providers:
            started = False
            try:
                async for chunk in provider.stream(messages, tools):
                    if not started:
                        started = True
                        self.model_name = provider.model_name
                    yield chunk
                return
            except Exception as exc:
                last_exc = exc
                if started:
                    raise
                logger.warning("LLM provider %s failed before first chunk: %s", provider.model_name, type(exc).__name__)
        if last_exc is not None:
            raise last_exc
        raise ApiError("LLM_ERROR", "No LLM provider is configured", 502)


def get_provider() -> ChatProvider:
    providers: list[ChatProvider] = []
    if settings.llm_api_key and settings.llm_model:
        providers.append(
            OpenAICompatibleProvider(
                api_key=settings.llm_api_key,
                base_url=settings.llm_base_url,
                model_name=settings.llm_model,
            )
        )
    if settings.llm_fallback_api_key and settings.llm_fallback_model:
        providers.append(
            OpenAICompatibleProvider(
                api_key=settings.llm_fallback_api_key,
                base_url=settings.llm_fallback_base_url or settings.llm_base_url,
                model_name=settings.llm_fallback_model,
                extra_body=dict(settings.llm_fallback_extra_body or {}),
            )
        )
    if not providers:
        raise ApiError("LLM_ERROR", "LLM_API_KEY is not configured on the server", 502)
    return providers[0] if len(providers) == 1 else FallbackChatProvider(providers)
