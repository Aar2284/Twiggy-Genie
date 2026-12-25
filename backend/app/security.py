"""Argon2 hashing, JWT encode/decode, current-user dependency, MCP bearer middleware."""

from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone

import jwt
from fastapi import Depends, Header, status
from pwdlib import PasswordHash
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.db import get_session
from app.models import User
from app.schemas.common import ApiError

_password_hash = PasswordHash.recommended()


def hash_password(password: str) -> str:
    return _password_hash.hash(password)


def verify_password(password: str, hashed: str) -> bool:
    return _password_hash.verify(password, hashed)


def create_access_token(user_id: uuid.UUID | str, *, is_eval: bool = False) -> str:
    now = datetime.now(timezone.utc)
    payload = {
        "sub": str(user_id),
        "type": "access",
        "is_eval": is_eval,
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(hours=settings.jwt_ttl_hours)).timestamp()),
    }
    return jwt.encode(payload, settings.jwt_secret, algorithm="HS256")


def decode_access_token(token: str) -> dict:
    try:
        payload = jwt.decode(
            token,
            settings.jwt_secret,
            algorithms=["HS256"],
            options={"require": ["sub", "exp", "iat", "type"]},
        )
        if payload.get("type") != "access":
            raise jwt.InvalidTokenError("wrong token type")
        uuid.UUID(str(payload["sub"]))
    except (jwt.PyJWTError, ValueError, KeyError, TypeError) as exc:
        raise ApiError(
            code="UNAUTHORIZED",
            message="Invalid or expired bearer token",
            status_code=status.HTTP_401_UNAUTHORIZED,
        ) from exc
    return payload


async def get_current_user(
    authorization: str | None = Header(default=None),
    session: AsyncSession = Depends(get_session),
) -> User:
    from sqlalchemy import select

    if not authorization or not authorization.lower().startswith("bearer "):
        raise ApiError(
            code="UNAUTHORIZED",
            message="Missing bearer token",
            status_code=status.HTTP_401_UNAUTHORIZED,
        )
    token = authorization.split(" ", 1)[1].strip()
    payload = decode_access_token(token)
    user = await session.get(User, uuid.UUID(str(payload["sub"])))
    if user is None:
        raise ApiError(
            code="UNAUTHORIZED",
            message="User for this token no longer exists",
            status_code=status.HTTP_401_UNAUTHORIZED,
        )
    return user
