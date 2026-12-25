"""Async SQLAlchemy engine, session factory, Base, get_session dependency, URL normalization."""

from __future__ import annotations

from collections.abc import AsyncIterator
from typing import Any

from sqlalchemy import make_url
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.orm import DeclarativeBase

from app.config import settings


class Base(DeclarativeBase):
    """Declarative base for all ORM models."""


def _coerce_postgres_url(raw_url: str):
    url = raw_url.strip()
    if url.startswith("postgres://"):
        url = "postgresql://" + url[len("postgres://") :]
    parsed = make_url(url)
    if parsed.drivername in ("postgresql", "postgres"):
        parsed = parsed.set(drivername="postgresql+asyncpg")
    return parsed


def database_connect_args(raw_url: str) -> dict[str, Any]:
    """Translate libpq-style query params (sslmode/ssl) into asyncpg connect args.

    Returns:
        dict with optional `ssl` and, for transaction poolers, `statement_cache_size`.
    """
    parsed = _coerce_postgres_url(raw_url)
    query = dict(parsed.query)
    args: dict[str, Any] = {}

    sslmode = query.get("sslmode")
    ssl_value = query.get("ssl")
    mode = sslmode or ssl_value
    if mode is not None:
        mode = str(mode).lower()
        if mode in ("disable", "false", "0", "off"):
            args["ssl"] = False
        elif mode in ("require", "prefer", "allow", "verify-ca", "verify-full", "true", "1", "on"):
            args["ssl"] = True

    host = parsed.host or ""
    if "pooler.supabase.com" in host or str(query.get("pgbouncer", "")).lower() == "true":
        args["statement_cache_size"] = 0

    return args


def normalize_database_url(raw_url: str) -> str:
    """Return an asyncpg-compatible SQLAlchemy URL without libpq-only query params."""
    parsed = _coerce_postgres_url(raw_url)
    query = dict(parsed.query)
    query.pop("sslmode", None)
    query.pop("ssl", None)
    query.pop("pgbouncer", None)
    return parsed.set(query=query).render_as_string(hide_password=False)


def create_engine_from_settings() -> AsyncEngine:
    return create_async_engine(
        normalize_database_url(settings.database_url),
        pool_pre_ping=True,
        pool_size=5,
        max_overflow=5,
        connect_args=database_connect_args(settings.database_url),
    )


engine: AsyncEngine = create_engine_from_settings()

AsyncSessionLocal = async_sessionmaker(
    bind=engine,
    class_=AsyncSession,
    expire_on_commit=False,
    autoflush=False,
)


async def get_session() -> AsyncIterator[AsyncSession]:
    async with AsyncSessionLocal() as session:
        yield session
