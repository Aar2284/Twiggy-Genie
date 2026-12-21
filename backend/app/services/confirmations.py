"""Server-side expiring, single-use order confirmation ids."""

from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone
from decimal import Decimal

from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.models import OrderConfirmation, User
from app.schemas.cart import CartItemOut, CartRestaurant, CartWarning
from app.schemas.common import ApiError
from app.schemas.order import PreviewOut
from app.services.cart import build_cart_state, get_or_create_cart
from app.services.guardrails import validate_orderable


def _now() -> datetime:
    return datetime.now(timezone.utc)


async def preview_order(session: AsyncSession, user: User) -> PreviewOut:
    cart = await get_or_create_cart(session, user.id, lock=True)
    state = await build_cart_state(session, cart, user)

    if not state.pairs or state.restaurant is None:
        raise ApiError("CART_EMPTY", "Your cart is empty. Add dishes before previewing an order.", 409)

    restaurant = state.restaurant
    if not restaurant.is_open:
        raise ApiError(
            "RESTAURANT_CLOSED",
            f"{restaurant.name} is currently closed and not accepting orders.",
            409,
            {"restaurant_id": restaurant.id},
        )
    for _, dish in state.pairs:
        validate_orderable(dish, restaurant, user)

    now = _now()
    expires_at = now + timedelta(seconds=settings.confirmation_ttl_seconds)
    threshold = Decimal(str(settings.over_budget_threshold_inr))
    requires_extra = state.total > threshold

    restaurant_snapshot = state.out.restaurant.model_dump(mode="json") if state.out.restaurant else None
    items_snapshot = [item.model_dump(mode="json") for item in state.items_out]
    warnings_snapshot = [warning.model_dump(mode="json") for warning in state.out.warnings]
    snapshot = {
        "restaurant": restaurant_snapshot,
        "items": items_snapshot,
        "item_count": state.out.item_count,
        "subtotal": str(state.subtotal),
        "delivery_fee": str(state.delivery_fee),
        "total": str(state.total),
        "prep_minutes": state.out.prep_minutes,
        "travel_minutes": state.out.travel_minutes,
        "eta_minutes": state.out.eta_minutes,
        "delivery_address": user.address,
        "warnings": warnings_snapshot,
    }

    confirmation = OrderConfirmation(
        id=uuid.uuid4(),
        user_id=user.id,
        cart_hash=state.hash,
        snapshot=snapshot,
        restaurant_id=restaurant.id,
        subtotal=state.subtotal,
        delivery_fee=state.delivery_fee,
        total=state.total,
        requires_extra_confirmation=requires_extra,
        expires_at=expires_at,
    )
    session.add(confirmation)
    await session.flush()

    out = PreviewOut(
        confirmation_id=str(confirmation.id),
        expires_at=expires_at,
        expires_in_seconds=settings.confirmation_ttl_seconds,
        restaurant=CartRestaurant(**restaurant_snapshot),
        items=[CartItemOut(**item) for item in items_snapshot],
        item_count=state.out.item_count,
        subtotal=float(state.subtotal),
        delivery_fee=float(state.delivery_fee),
        total=float(state.total),
        prep_minutes=state.out.prep_minutes,
        travel_minutes=state.out.travel_minutes,
        eta_minutes=state.out.eta_minutes or 0,
        requires_extra_confirmation=requires_extra,
        over_budget_threshold=float(threshold),
        delivery_address=user.address,
        warnings=[CartWarning(**warning) for warning in warnings_snapshot],
    )
    await session.commit()
    return out
