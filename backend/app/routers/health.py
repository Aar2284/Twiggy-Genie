"""GET /api/health endpoint."""

from __future__ import annotations

from datetime import datetime, timezone

from fastapi import APIRouter
from fastapi.responses import JSONResponse
from sqlalchemy import text

from app.config import settings
from app.db import engine

router = APIRouter(tags=["health"])


def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


@router.get("/api/health")
async def health() -> JSONResponse:
    try:
        async with engine.connect() as connection:
            await connection.execute(text("SELECT 1"))
        return JSONResponse(
            {"status": "ok", "db": "ok", "version": settings.app_version, "time": _now()}
        )
    except Exception:
        return JSONResponse(
            {"status": "degraded", "db": "error", "version": settings.app_version, "time": _now()},
            status_code=503,
        )
