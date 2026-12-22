"""Order placement, timestamp-derived lifecycle, tracking, and cancellation."""

from __future__ import annotations

import asyncio
import time
import uuid
from collections.abc import AsyncIterator
from datetime import datetime, timedelta, timezone

from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.db import AsyncSessionLocal
from app.models import Order, OrderConfirmation, OrderItem, Restaurant, User
from app.schemas.common import ApiError
from app.schemas.order import (
    OrderEnvelope,
    OrderItemOut,
    OrderOut,
    OrderRestaurant,
    OrdersListOut,
    TimelineStage,
)
from app.services.cart import build_cart_state, get_or_create_cart
from app.services.guardrails import validate_orderable
from app.services.sse import sse_event, sse_ping

CANCELLABLE_STATUSES = ("PLACED", "ACCEPTED")
TERMINAL_STATUSES = ("DELIVERED", "CANCELLED")
_STAGE_ATTRS = (
    ("PLACED", "placed_at"),
    ("ACCEPTED", "accepted_at"),
    ("PREPARING", "preparing_at"),
    ("OUT_FOR_DELIVERY", "out_for_delivery_at"),
    ("DELIVERED", "delivered_at"),
)
_NEXT_STAGE = {
    "PLACED": ("ACCEPTED", "accepted_at"),
    "ACCEPTED": ("PREPARING", "preparing_at"),
    "PREPARING": ("OUT_FOR_DELIVERY", "out_for_delivery_at"),
    "OUT_FOR_DELIVERY": ("DELIVERED", "delivered_at"),
}


def _now() -> datetime:
    return datetime.now(timezone.utc)


def derive_status(order: Order, now: datetime) -> str:
    """Pure, restart-safe status from stored timestamps + cancelled_at."""
    if order.cancelled_at is not None:
        return "CANCELLED"
    if now >= order.delivered_at:
        return "DELIVERED"
    if now >= order.out_for_delivery_at:
        return "OUT_FOR_DELIVERY"
    if now >= order.preparing_at:
        return "PREPARING"
    if now >= order.accepted_at:
        return "ACCEPTED"
    return "PLACED"


def build_order_out(
    order: Order,
    restaurant: Restaurant,
    items: list[OrderItem],
    now: datetime | None = None,
) -> OrderOut:
    now = now or _now()
    status = derive_status(order, now)
    next_pair = _NEXT_STAGE.get(status)
    next_status = next_pair[0] if next_pair else None
    next_transition_at = getattr(order, next_pair[1]) if next_pair else None
    timeline = [
        TimelineStage(status=stage, at=getattr(order, attribute))
        for stage, attribute in _STAGE_ATTRS
    ]
    items_out = [
        OrderItemOut(
            dish_id=item.dish_id,
            name=item.name,
            veg_type=item.veg_type,
            jain_friendly=item.jain_friendly,
            spice_level=item.spice_level,
            allergens=list(item.allergens or []),
            quantity=item.quantity,
            unit_price=item.unit_price,
            line_total=item.line_total,
            prep_minutes=item.prep_minutes,
        )
        for item in items
    ]
    return OrderOut(
        id=str(order.id),
        restaurant=OrderRestaurant(
            id=restaurant.id,
            name=restaurant.name,
            city=restaurant.city,
            cuisine=restaurant.cuisine,
        ),
        status=status,
        placed_at=order.placed_at,
        eta_minutes=order.eta_minutes,
        prep_minutes=order.prep_minutes,
        travel_minutes=order.travel_minutes,
        cancelled_at=order.cancelled_at,
        can_cancel=status in CANCELLABLE_STATUSES,
        next_status=next_status,
        next_transition_at=next_transition_at,
        timeline=timeline,
        items=items_out,
        item_count=sum(item.quantity for item in items),
        subtotal=float(order.subtotal),
        delivery_fee=float(order.delivery_fee),
        total=float(order.total),
        delivery_address=order.delivery_address,
        over_budget_acknowledged=order.over_budget_acknowledged,
        confirmation_id=str(order.confirmation_id),
    )


async def _order_out(session: AsyncSession, order: Order, now: datetime | None = None) -> OrderOut:
    restaurant = await session.get(Restaurant, order.restaurant_id)
    items = (
        (
            await session.execute(
                select(OrderItem).where(OrderItem.order_id == order.id).order_by(OrderItem.dish_id)
            )
        )
        .scalars()
        .all()
    )
    return build_order_out(order, restaurant, list(items), now)


def _parse_uuid(value: str, code: str, message: str, status_code: int = 404) -> uuid.UUID:
    try:
        return uuid.UUID(str(value))
    except (ValueError, AttributeError, TypeError) as exc:
        raise ApiError(code, message, status_code) from exc


async def place_order(
    session: AsyncSession,
    user: User,
    confirmation_id: str,
    confirm_over_budget: bool = False,
) -> OrderOut:
    confirmation_uuid = _parse_uuid(
        confirmation_id, "CONFIRMATION_NOT_FOUND", "Confirmation not found", 404
    )
    confirmation = await session.scalar(
        select(OrderConfirmation)
        .where(OrderConfirmation.id == confirmation_uuid, OrderConfirmation.user_id == user.id)
        .with_for_update()
    )
    if confirmation is None:
        raise ApiError("CONFIRMATION_NOT_FOUND", "Confirmation not found", 404)

    now = _now()
    if confirmation.consumed_at is not None:
        raise ApiError("CONFIRMATION_USED", "This confirmation has already been used", 409)
    if confirmation.expires_at <= now:
        raise ApiError("CONFIRMATION_EXPIRED", "This confirmation has expired; preview again", 409)

    cart = await get_or_create_cart(session, user.id, lock=True)
    state = await build_cart_state(session, cart, user)
    if not state.pairs or state.restaurant is None:
        raise ApiError("CART_EMPTY", "Your cart is empty. Preview again before placing an order.", 409)
    if state.hash != confirmation.cart_hash:
        raise ApiError(
            "CONFIRMATION_STALE",
            "Your cart changed after the preview. Preview the order again before placing it.",
            409,
        )

    restaurant = state.restaurant
    for _, dish in state.pairs:
        validate_orderable(dish, restaurant, user)

    if confirmation.requires_extra_confirmation and not confirm_over_budget:
        raise ApiError(
            "OVER_BUDGET_ACK_REQUIRED",
            "This order total exceeds Rs 2,000. The user must explicitly confirm again.",
            409,
            {
                "total": float(confirmation.total),
                "over_budget_threshold": settings.over_budget_threshold_inr,
            },
        )

    consumed = await session.execute(
        update(OrderConfirmation)
        .where(OrderConfirmation.id == confirmation.id, OrderConfirmation.consumed_at.is_(None))
        .values(consumed_at=now)
        .returning(OrderConfirmation.id)
    )
    if consumed.scalar_one_or_none() is None:
        raise ApiError("CONFIRMATION_USED", "This confirmation has already been used", 409)

    accepted_at = now + timedelta(seconds=settings.sim_accept_seconds)
    preparing_at = accepted_at + timedelta(seconds=settings.sim_prepare_seconds)
    out_for_delivery_at = preparing_at + timedelta(seconds=settings.sim_out_seconds)
    delivered_at = out_for_delivery_at + timedelta(seconds=settings.sim_deliver_seconds)

    order = Order(
        id=uuid.uuid4(),
        user_id=user.id,
        restaurant_id=restaurant.id,
        confirmation_id=confirmation.id,
        placed_at=now,
        accepted_at=accepted_at,
        preparing_at=preparing_at,
        out_for_delivery_at=out_for_delivery_at,
        delivered_at=delivered_at,
        prep_minutes=state.out.prep_minutes,
        travel_minutes=state.out.travel_minutes,
        eta_minutes=state.out.eta_minutes or 0,
        subtotal=state.subtotal,
        delivery_fee=state.delivery_fee,
        total=state.total,
        delivery_address=user.address,
        over_budget_acknowledged=bool(confirm_over_budget),
    )
    session.add(order)
    await session.flush()

    order_items: list[OrderItem] = []
    for cart_item, dish in state.pairs:
        line_total = cart_item.unit_price * cart_item.quantity
        item = OrderItem(
            id=uuid.uuid4(),
            order_id=order.id,
            dish_id=dish.id,
            name=dish.name,
            veg_type=dish.veg_type,
            jain_friendly=dish.jain_friendly,
            spice_level=dish.spice_level,
            allergens=list(dish.allergens or []),
            prep_minutes=dish.prep_minutes,
            quantity=cart_item.quantity,
            unit_price=cart_item.unit_price,
            line_total=line_total,
        )
        session.add(item)
        order_items.append(item)

    for cart_item, _ in state.pairs:
        await session.delete(cart_item)
    cart.restaurant_id = None
    cart.updated_at = now
    await session.flush()

    out = build_order_out(
        order,
        restaurant,
        sorted(order_items, key=lambda item: item.dish_id),
        now,
    )
    await session.commit()
    return out


async def list_orders(
    session: AsyncSession,
    user: User,
    *,
    status: str | None = None,
    limit: int = 20,
    offset: int = 0,
) -> OrdersListOut:
    orders = (
        (
            await session.execute(
                select(Order).where(Order.user_id == user.id).order_by(Order.placed_at.desc())
            )
        )
        .scalars()
        .all()
    )
    now = _now()
    outs: list[OrderOut] = []
    for order in orders:
        out = await _order_out(session, order, now)
        if status is None or out.status == status:
            outs.append(out)
    return OrdersListOut(orders=outs[offset : offset + limit], total=len(outs))


async def _get_owned_order(
    session: AsyncSession, user: User, order_id: str, *, lock: bool = False
) -> Order:
    order_uuid = _parse_uuid(order_id, "ORDER_NOT_FOUND", "Order not found", 404)
    stmt = select(Order).where(Order.id == order_uuid, Order.user_id == user.id)
    if lock:
        stmt = stmt.with_for_update()
    order = await session.scalar(stmt)
    if order is None:
        raise ApiError("ORDER_NOT_FOUND", "Order not found", 404)
    return order


async def get_order(session: AsyncSession, user: User, order_id: str) -> OrderEnvelope:
    order = await _get_owned_order(session, user, order_id)
    return OrderEnvelope(order=await _order_out(session, order))


async def ensure_order_owned(session: AsyncSession, user: User, order_id: str) -> str:
    order = await _get_owned_order(session, user, order_id)
    return str(order.id)


async def cancel_order(session: AsyncSession, user: User, order_id: str) -> OrderEnvelope:
    order = await _get_owned_order(session, user, order_id, lock=True)
    now = _now()
    current = derive_status(order, now)
    if current not in CANCELLABLE_STATUSES:
        raise ApiError(
            "ORDER_NOT_CANCELLABLE",
            f"Order cannot be cancelled in status {current}.",
            409,
            {"current_status": current, "order_id": str(order.id)},
        )
    order.cancelled_at = now
    await session.flush()
    out = await _order_out(session, order, now)
    await session.commit()
    return OrderEnvelope(order=out)


async def order_event_stream(user_id: uuid.UUID, order_id: str) -> AsyncIterator[str]:
    """SSE generator: polls DB every <=2s; restart/reconnect safe because status is derived."""
    order_uuid = uuid.UUID(order_id)
    last_key: tuple | None = None
    last_ping = time.monotonic()
    try:
        while True:
            async with AsyncSessionLocal() as session:
                order = await session.scalar(
                    select(Order).where(Order.id == order_uuid, Order.user_id == user_id)
                )
                if order is None:
                    yield sse_event(
                        "error",
                        {"error": {"code": "ORDER_NOT_FOUND", "message": "Order not found", "details": {}}},
                    )
                    return
                out = await _order_out(session, order)

            now = _now()
            key = (
                out.status,
                out.cancelled_at.isoformat() if out.cancelled_at else None,
                out.next_transition_at.isoformat() if out.next_transition_at else None,
            )
            if key != last_key:
                last_key = key
                is_terminal = out.status in TERMINAL_STATUSES
                next_at = (
                    out.next_transition_at.isoformat().replace("+00:00", "Z")
                    if out.next_transition_at
                    else None
                )
                yield sse_event(
                    "order_status",
                    {
                        "order": out.model_dump(mode="json"),
                        "is_terminal": is_terminal,
                        "next_transition_at": next_at,
                    },
                    event_id=f"{out.status}-{int(now.timestamp() * 1000)}",
                )
                if is_terminal:
                    yield sse_event("done", {"order_id": out.id, "status": out.status})
                    return

            sleep_for = 2.0
            if out.next_transition_at is not None:
                delta = (out.next_transition_at - now).total_seconds()
                sleep_for = max(0.05, min(sleep_for, delta))

            if time.monotonic() - last_ping >= 15:
                yield sse_ping()
                last_ping = time.monotonic()
            await asyncio.sleep(sleep_for)
            if time.monotonic() - last_ping >= 15:
                yield sse_ping()
                last_ping = time.monotonic()
    except asyncio.CancelledError:
        return
    except Exception:
        yield sse_event(
            "error",
            {"error": {"code": "INTERNAL_ERROR", "message": "Order stream failed", "details": {}}},
        )
