"""Application settings loaded from environment (pydantic-settings)."""

from __future__ import annotations

from functools import lru_cache
from pathlib import Path
from typing import Any

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parent.parent

CITY_CENTERS: dict[str, tuple[float, float]] = {
    "Bengaluru": (12.9716, 77.5946),
    "Mumbai": (19.0760, 72.8777),
    "Delhi": (28.6139, 77.2090),
    "Hyderabad": (17.3850, 78.4867),
    "Chennai": (13.0827, 80.2707),
    "Pune": (18.5204, 73.8567),
}


class Settings(BaseSettings):
    """All backend configuration; env var names are case-insensitive (DATABASE_URL -> database_url)."""

    model_config = SettingsConfigDict(
        env_file=(str(BACKEND_DIR / ".env"), str(BACKEND_DIR.parent / ".env")),
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
    )

    app_name: str = "Twiggy Genie API"
    app_version: str = "1.0.0"

    # Database + auth (required; fail fast if missing)
    database_url: str
    jwt_secret: str = Field(min_length=32)
    jwt_ttl_hours: int = 168

    # CORS
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"
    cors_origin_regex: str | None = r"https://.*\.vercel\.app"

    # LLM (OpenAI-compatible provider) + optional fallback provider
    llm_base_url: str = "https://generativelanguage.googleapis.com/v1beta/openai/"
    llm_api_key: str = ""
    llm_model: str = "gemini-3.5-flash-lite"
    llm_fallback_base_url: str = ""
    llm_fallback_api_key: str = ""
    llm_fallback_model: str = ""
    llm_extra_body: dict[str, Any] = Field(default_factory=dict)
    llm_fallback_extra_body: dict[str, Any] = Field(default_factory=dict)
    llm_max_attempts: int = 2
    llm_retry_backoff_seconds: float = 0.75
    llm_timeout_seconds: float = 15.0
    llm_input_cost_per_mtok: float = 0.0
    llm_output_cost_per_mtok: float = 0.0

    # Orders / guardrails
    confirmation_ttl_seconds: int = 600
    over_budget_threshold_inr: float = 2000
    delivery_fee_inr: float = 0

    # Order lifecycle simulator (compressed real-time seconds per stage)
    sim_accept_seconds: int = 15
    sim_prepare_seconds: int = 15
    sim_out_seconds: int = 20
    sim_deliver_seconds: int = 30

    # ETA model
    avg_speed_kmph: float = 25.0
    road_factor: float = 1.2
    pickup_buffer_minutes: int = 2

    @property
    def cors_origin_list(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
