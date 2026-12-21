"""Auth endpoints: POST /api/auth/signup, POST /api/auth/login, GET /api/auth/me."""

from __future__ import annotations

from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import get_session
from app.models import User
from app.schemas.auth import AuthOut, LoginIn, SignupIn, UserEnvelope
from app.security import get_current_user
from app.services import users as users_service
from app.services.users import user_out

router = APIRouter(prefix="/api/auth", tags=["auth"])


@router.post("/signup", status_code=201, response_model=AuthOut)
async def signup(payload: SignupIn, session: AsyncSession = Depends(get_session)) -> AuthOut:
    return await users_service.signup(session, payload)


@router.post("/login", response_model=AuthOut)
async def login(payload: LoginIn, session: AsyncSession = Depends(get_session)) -> AuthOut:
    return await users_service.login(session, str(payload.email), payload.password)


@router.get("/me", response_model=UserEnvelope)
async def me(user: User = Depends(get_current_user)) -> UserEnvelope:
    return UserEnvelope(user=user_out(user))
