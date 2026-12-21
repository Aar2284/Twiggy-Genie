"""POST /api/eval/token endpoint."""

from __future__ import annotations

from fastapi import APIRouter, Depends, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import get_session
from app.schemas.auth import EvalTokenIn, EvalTokenOut
from app.services import users as users_service

router = APIRouter(prefix="/api/eval", tags=["eval"])


@router.post("/token", status_code=status.HTTP_201_CREATED, response_model=EvalTokenOut)
async def eval_token(payload: EvalTokenIn, session: AsyncSession = Depends(get_session)) -> EvalTokenOut:
    return await users_service.create_eval_user(session, payload)
