from __future__ import annotations

import pytest

from app.agent.provider import FallbackChatProvider, StreamChunk, Usage, _is_retryable


class FailingProvider:
    model_name = "failing-model"

    async def stream(self, messages, tools):
        raise RuntimeError("provider down")
        yield  # pragma: no cover


class OkProvider:
    model_name = "ok-model"

    async def stream(self, messages, tools):
        yield StreamChunk(text="hello", usage=Usage(prompt_tokens=1, completion_tokens=1, total_tokens=2))


@pytest.mark.asyncio
async def test_fallback_provider_switches_before_first_chunk():
    router = FallbackChatProvider([FailingProvider(), OkProvider()])
    chunks = [chunk async for chunk in router.stream([], [])]
    assert [chunk.text for chunk in chunks] == ["hello"]
    assert router.model_name == "ok-model"


@pytest.mark.asyncio
async def test_fallback_provider_raises_if_all_fail():
    router = FallbackChatProvider([FailingProvider(), FailingProvider()])
    with pytest.raises(RuntimeError):
        _ = [chunk async for chunk in router.stream([], [])]


def test_retryable_classification():
    class RateLimit(Exception):
        status_code = 429

    class AuthError(Exception):
        status_code = 401

    assert _is_retryable(RateLimit())
    assert not _is_retryable(AuthError())
    assert _is_retryable(TimeoutError("timeout"))
    assert _is_retryable(RuntimeError("service temporarily overloaded"))
