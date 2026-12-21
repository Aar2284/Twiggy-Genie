"""Profile endpoint: PATCH /api/profile."""

from __future__ import annotations

from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import get_session
from app.models import User
from app.schemas.auth import ProfilePatch, UserEnvelope
from app.security import get_current_user
from app.services import users as users_service

router = APIRouter(prefix="/api", tags=["profile"])


@router.patch("/profile", response_model=UserEnvelope)
async def update_profile(
    payload: ProfilePatch,
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
) -> UserEnvelope:
    return await users_service.update_profile(session, user, payload)
