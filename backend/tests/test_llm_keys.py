"""Live checks for the configured real LLM API keys.

Run with:  pytest -m live tests/test_llm_keys.py -s
Default pytest runs skip these (pytest.ini addopts excludes 'live').
"""

from __future__ import annotations

import asyncio

import pytest

from app.agent.provider import OpenAICompatibleProvider, get_provider
from app.config import settings


async def _collect_text(provider: OpenAICompatibleProvider, prompt: str, timeout: float = 90.0) -> str:
    parts: list[str] = []
    async with asyncio.timeout(timeout):
        async for chunk in provider.stream([{"role": "user", "content": prompt}], []):
            if chunk.text:
                parts.append(chunk.text)
    return "".join(parts)


def test_llm_keys_are_configured():
    assert settings.llm_api_key, "LLM_API_KEY is missing"
    assert settings.llm_model, "LLM_MODEL is missing"
    assert settings.llm_base_url, "LLM_BASE_URL is missing"
    assert settings.llm_fallback_api_key, "LLM_FALLBACK_API_KEY is missing"
    assert settings.llm_fallback_model, "LLM_FALLBACK_MODEL is missing"
    # https://aistudio.google.com/api-keys is the key-management web page, not an API endpoint.
    assert "aistudio.google.com" not in settings.llm_base_url
    assert "aistudio.google.com" not in settings.llm_fallback_base_url


@pytest.mark.live
@pytest.mark.asyncio
async def test_primary_llm_api_key_works():
    provider = OpenAICompatibleProvider()
    text = await _collect_text(provider, "Reply with exactly: OK")
    print(f"\nprimary provider {provider.model_name} replied: {text!r}")
    assert "ok" in text.lower(), f"unexpected reply: {text!r}"


@pytest.mark.live
@pytest.mark.asyncio
async def test_fallback_llm_api_key_works():
    provider = OpenAICompatibleProvider(
        api_key=settings.llm_fallback_api_key,
        base_url=settings.llm_fallback_base_url,
        model_name=settings.llm_fallback_model,
    )
    try:
        text = await _collect_text(provider, "Reply with exactly: OK")
    except Exception as exc:
        pytest.fail(
            "Fallback LLM API key was rejected: "
            f"{type(exc).__name__}: {str(exc)[:200]}. "
            "LLM_FALLBACK_BASE_URL must be the OpenAI-compatible API endpoint "
            "(https://generativelanguage.googleapis.com/v1beta/openai/), NOT the "
            "https://aistudio.google.com/api-keys page. Create/copy a valid Gemini API key "
            "from that page (API keys usually start with 'AIza', not 'AQ.')."
        )
    print(f"\nfallback provider {provider.model_name} replied: {text!r}")
    assert "ok" in text.lower(), f"unexpected reply: {text!r}"


@pytest.mark.live
@pytest.mark.asyncio
async def test_provider_chain_works():
    provider = get_provider()
    text = await _collect_text(provider, "Reply with exactly: OK")
    print(f"\nprovider chain ({type(provider).__name__}, {provider.model_name}) replied: {text!r}")
    assert "ok" in text.lower(), f"unexpected reply: {text!r}"
