"""FastAPI app entrypoint: lifespan, CORS, error handlers, API routers, root-mounted MCP."""

from __future__ import annotations

import logging
import sys
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.encoders import jsonable_encoder

from app.config import settings
from app.db import engine
from app.mcp.server import create_mcp_asgi_app, mcp
from app.schemas.common import ApiError
from app.routers import auth, cart, catalog, chat, eval, health, orders, profile


def configure_logging() -> None:
    """Structured key=value logs; callers only log tool/model/error metadata, never tokens or prompts."""
    root = logging.getLogger()
    if not root.handlers:
        handler = logging.StreamHandler(sys.stdout)
        handler.setFormatter(
            logging.Formatter("ts=%(asctime)s level=%(levelname)s logger=%(name)s msg=%(message)s")
        )
        root.addHandler(handler)
    root.setLevel(logging.INFO)


configure_logging()
logger = logging.getLogger("twiggy")
logger.info(
    "startup llm_primary_base=%s llm_primary_model=%s llm_fallback_model=%s",
    settings.llm_base_url,
    settings.llm_model,
    settings.llm_fallback_model or "-",
)

mcp_http_app = create_mcp_asgi_app()


@asynccontextmanager
async def lifespan(app: FastAPI):
    async with mcp.session_manager.run():
        yield
    await engine.dispose()


app = FastAPI(title=settings.app_name, version=settings.app_version, lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_origin_regex=settings.cors_origin_regex,
    allow_credentials=False,
    allow_methods=["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "Accept", "Last-Event-ID", "Mcp-Session-Id"],
    expose_headers=["Content-Type", "Mcp-Session-Id"],
    max_age=600,
)


@app.exception_handler(ApiError)
async def api_error_handler(request: Request, exc: ApiError) -> JSONResponse:
    headers = {"WWW-Authenticate": "Bearer"} if exc.code == "UNAUTHORIZED" else None
    return JSONResponse(exc.body(), status_code=exc.status_code, headers=headers)


@app.exception_handler(RequestValidationError)
async def validation_error_handler(request: Request, exc: RequestValidationError) -> JSONResponse:
    return JSONResponse(
        {
            "error": {
                "code": "VALIDATION_ERROR",
                "message": "Invalid request",
                "details": {"errors": jsonable_encoder(exc.errors())},
            }
        },
        status_code=422,
    )


@app.get("/", include_in_schema=False)
async def root() -> dict:
    return {
        "name": settings.app_name,
        "version": settings.app_version,
        "status": "ok",
        "health": "/api/health",
        "docs": "/docs",
        "mcp": "/mcp",
    }


app.include_router(health.router)
app.include_router(auth.router)
app.include_router(profile.router)
app.include_router(eval.router)
app.include_router(catalog.router)
app.include_router(cart.router)
app.include_router(orders.router)
app.include_router(chat.router)

# Mounted last so all /api routes and /docs keep precedence; inner MCP route is /mcp (no 307).
app.mount("/", mcp_http_app)
