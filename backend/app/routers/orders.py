"""Order endpoints: place, list, detail, cancel, and SSE event stream."""

from __future__ import annotations

from fastapi import APIRouter, Depends, Query, status
from fastapi.responses import StreamingResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import get_session
from app.models import User
from app.schemas.common import OrderState
from app.schemas.order import OrderEnvelope, OrdersListOut, PlaceOrderIn
from app.security import get_current_user
from app.services import orders as orders_service
from app.services.sse import NO_BUFFER_HEADERS

router = APIRouter(prefix="/api/orders", tags=["orders"])


@router.post("", status_code=status.HTTP_201_CREATED, response_model=OrderEnvelope)
async def place_order(
    payload: PlaceOrderIn,
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
) -> OrderEnvelope:
    order = await orders_service.place_order(
        session,
        user,
        payload.confirmation_id,
        confirm_over_budget=payload.confirm_over_budget,
    )
    return OrderEnvelope(order=order)


@router.get("", response_model=OrdersListOut)
async def list_orders(
    status_filter: OrderState | None = Query(default=None, alias="status"),
    limit: int = Query(default=20, ge=1, le=50),
    offset: int = Query(default=0, ge=0),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
) -> OrdersListOut:
    return await orders_service.list_orders(
        session, user, status=status_filter, limit=limit, offset=offset
    )


@router.get("/{order_id}/events")
async def order_events(
    order_id: str,
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
) -> StreamingResponse:
    owned_id = await orders_service.ensure_order_owned(session, user, order_id)
    return StreamingResponse(
        orders_service.order_event_stream(user.id, owned_id),
        media_type="text/event-stream",
        headers=NO_BUFFER_HEADERS,
    )


@router.post("/{order_id}/cancel", response_model=OrderEnvelope)
async def cancel_order(
    order_id: str,
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
) -> OrderEnvelope:
    return await orders_service.cancel_order(session, user, order_id)


@router.get("/{order_id}", response_model=OrderEnvelope)
async def get_order(
    order_id: str,
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
) -> OrderEnvelope:
    return await orders_service.get_order(session, user, order_id)
