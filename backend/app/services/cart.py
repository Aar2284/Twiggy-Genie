"""Cart mutations, single-restaurant rule, and cart response builder."""

from __future__ import annotations

import hashlib
import json
import uuid
from dataclasses import dataclass
from datetime import datetime, timezone
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.models import Cart, CartItem, Dish, Restaurant, User
from app.schemas.cart import (
    CartItemOut,
    CartOut,
    CartRestaurant,
    CartWarning,
)
from app.schemas.common import ApiError
from app.services.catalog import haversine_km, travel_minutes
from app.services.guardrails import check_dish, validate_orderable

MAX_LINE_QUANTITY = 20
MAX_TOTAL_QUANTITY = 50


@dataclass
class CartState:
    cart: Cart
    restaurant: Restaurant | None
    pairs: list[tuple[CartItem, Dish]]
    out: CartOut
    items_out: list[CartItemOut]
    hash: str
    subtotal: Decimal
    delivery_fee: Decimal
    total: Decimal


def _now() -> datetime:
    return datetime.now(timezone.utc)


def compute_cart_hash(
    restaurant_id: str,
    pairs: list[tuple[CartItem, Dish]],
    subtotal: Decimal,
    delivery_fee: Decimal,
    total: Decimal,
) -> str:
    payload = {
        "restaurant_id": restaurant_id,
        "items": sorted([[item.dish_id, item.quantity, item.unit_price] for item, _ in pairs]),
        "subtotal": str(subtotal),
        "delivery_fee": str(delivery_fee),
        "total": str(total),
    }
    canonical = json.dumps(payload, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


async def get_or_create_cart(session: AsyncSession, user_id: uuid.UUID, *, lock: bool = False) -> Cart:
    stmt = select(Cart).where(Cart.user_id == user_id)
    if lock:
        stmt = stmt.with_for_update()
    cart = await session.scalar(stmt)
    if cart is None:
        cart = Cart(id=uuid.uuid4(), user_id=user_id)
        session.add(cart)
        await session.flush()
    return cart


async def load_cart_pairs(session: AsyncSession, cart: Cart) -> list[tuple[CartItem, Dish]]:
    rows = (
        await session.execute(
            select(CartItem, Dish)
            .join(Dish, CartItem.dish_id == Dish.id)
            .where(CartItem.cart_id == cart.id)
            .order_by(CartItem.added_at, CartItem.dish_id)
        )
    ).all()
    return [(row[0], row[1]) for row in rows]


async def build_cart_state(session: AsyncSession, cart: Cart, user: User) -> CartState:
    pairs = await load_cart_pairs(session, cart)
    restaurant = await session.get(Restaurant, cart.restaurant_id) if cart.restaurant_id else None
    items_out: list[CartItemOut] = []
    warnings: list[CartWarning] = []
    subtotal = Decimal("0")
    incompatible_ids: list[str] = []

    for item, dish in pairs:
        compatible, reasons = check_dish(dish, user)
        line_total = item.unit_price * item.quantity
        subtotal += Decimal(line_total)
        if not compatible:
            incompatible_ids.append(dish.id)
        items_out.append(
            CartItemOut(
                item_id=str(item.id),
                dish_id=dish.id,
                name=dish.name,
                veg_type=dish.veg_type,
                jain_friendly=dish.jain_friendly,
                spice_level=dish.spice_level,
                allergens=list(dish.allergens or []),
                unit_price=item.unit_price,
                quantity=item.quantity,
                line_total=line_total,
                prep_minutes=dish.prep_minutes,
                is_compatible=compatible,
                incompatibility_reasons=reasons,
            )
        )

    delivery_fee = Decimal(str(settings.delivery_fee_inr)) if pairs else Decimal("0")
    total = subtotal + delivery_fee
    prep_minutes = max((dish.prep_minutes for _, dish in pairs), default=0)
    travel = 0
    if restaurant is not None:
        distance = haversine_km(float(user.lat), float(user.lng), float(restaurant.lat), float(restaurant.lng))
        travel = travel_minutes(distance)
        if not restaurant.is_open:
            warnings.append(
                CartWarning(
                    code="RESTAURANT_CLOSED",
                    message=f"{restaurant.name} is currently closed and cannot accept orders.",
                )
            )
    if incompatible_ids:
        warnings.append(
            CartWarning(
                code="ITEM_INCOMPATIBLE",
                message=f"Cart contains items incompatible with your profile: {', '.join(incompatible_ids)}",
            )
        )
    eta_minutes = (prep_minutes + travel) if pairs and restaurant is not None else None
    restaurant_out = (
        CartRestaurant(
            id=restaurant.id,
            name=restaurant.name,
            city=restaurant.city,
            cuisine=restaurant.cuisine,
            is_open=restaurant.is_open,
            accepting_orders=restaurant.is_open,
        )
        if restaurant is not None
        else None
    )
    out = CartOut(
        cart_id=str(cart.id),
        restaurant=restaurant_out,
        items=items_out,
        item_count=sum(item.quantity for item, _ in pairs),
        subtotal=float(subtotal),
        delivery_fee=float(delivery_fee),
        total=float(total),
        prep_minutes=prep_minutes,
        travel_minutes=travel,
        eta_minutes=eta_minutes,
        warnings=warnings,
    )
    cart_hash = compute_cart_hash(
        restaurant.id if restaurant is not None else "",
        pairs,
        subtotal,
        delivery_fee,
        total,
    )
    return CartState(
        cart=cart,
        restaurant=restaurant,
        pairs=pairs,
        out=out,
        items_out=items_out,
        hash=cart_hash,
        subtotal=subtotal,
        delivery_fee=delivery_fee,
        total=total,
    )


async def get_cart(session: AsyncSession, user: User) -> CartOut:
    cart = await get_or_create_cart(session, user.id)
    state = await build_cart_state(session, cart, user)
    await session.commit()
    return state.out


async def add_to_cart(
    session: AsyncSession,
    user: User,
    dish_id: str,
    quantity: int = 1,
    mode: str = "add",
    replace_cart: bool = False,
) -> CartOut:
    cart = await get_or_create_cart(session, user.id, lock=True)
    dish = await session.get(Dish, dish_id)
    if dish is None:
        raise ApiError("DISH_NOT_FOUND", f"Dish {dish_id} not found", 404)
    restaurant = await session.get(Restaurant, dish.restaurant_id)
    if restaurant is None:
        raise ApiError("DISH_NOT_FOUND", f"Dish {dish_id} has no restaurant", 404)

    pairs = await load_cart_pairs(session, cart)

    if mode == "remove":
        target = next((item for item, _ in pairs if item.dish_id == dish_id), None)
        if target is None:
            raise ApiError("CART_ITEM_NOT_FOUND", f"Dish {dish_id} is not in your cart", 404)
        await session.delete(target)
        await session.flush()
        remaining = await load_cart_pairs(session, cart)
        if not remaining:
            cart.restaurant_id = None
        cart.updated_at = _now()
        state = await build_cart_state(session, cart, user)
        out = state.out
        await session.commit()
        return out

    if mode not in ("add", "set"):
        raise ApiError("VALIDATION_ERROR", f"Unsupported mode {mode}", 422)
    if not (1 <= quantity <= MAX_LINE_QUANTITY):
        raise ApiError(
            "VALIDATION_ERROR",
            f"Quantity must be between 1 and {MAX_LINE_QUANTITY}",
            422,
            {"quantity": quantity},
        )

    validate_orderable(dish, restaurant, user)

    if replace_cart:
        for item, _ in pairs:
            await session.delete(item)
        await session.flush()
        pairs = []
        cart.restaurant_id = None

    current_restaurant_id = cart.restaurant_id or (pairs[0][1].restaurant_id if pairs else None)
    if pairs and current_restaurant_id and current_restaurant_id != dish.restaurant_id:
        raise ApiError(
            "CART_RESTAURANT_CONFLICT",
            f"Your cart has items from {current_restaurant_id}. Use replace_cart=true to switch restaurants.",
            409,
            {"cart_restaurant_id": current_restaurant_id, "requested_restaurant_id": dish.restaurant_id},
        )

    existing = next((item for item, _ in pairs if item.dish_id == dish_id), None)
    new_quantity = (existing.quantity + quantity) if (mode == "add" and existing is not None) else quantity
    if not (1 <= new_quantity <= MAX_LINE_QUANTITY):
        raise ApiError(
            "VALIDATION_ERROR",
            f"Quantity must be between 1 and {MAX_LINE_QUANTITY}",
            422,
            {"quantity": new_quantity},
        )
    other_total = sum(item.quantity for item, _ in pairs if existing is None or item.id != existing.id)
    if other_total + new_quantity > MAX_TOTAL_QUANTITY:
        raise ApiError(
            "VALIDATION_ERROR",
            f"Total quantity in cart cannot exceed {MAX_TOTAL_QUANTITY}",
            422,
            {"total_quantity": other_total + new_quantity},
        )

    if existing is not None:
        existing.quantity = new_quantity
        existing.unit_price = dish.price
    else:
        session.add(
            CartItem(
                id=uuid.uuid4(),
                cart_id=cart.id,
                dish_id=dish.id,
                quantity=new_quantity,
                unit_price=dish.price,
            )
        )
    cart.restaurant_id = dish.restaurant_id
    cart.updated_at = _now()
    await session.flush()
    state = await build_cart_state(session, cart, user)
    out = state.out
    await session.commit()
    return out


def _parse_item_id(item_id: str) -> uuid.UUID:
    try:
        return uuid.UUID(str(item_id))
    except (ValueError, AttributeError, TypeError) as exc:
        raise ApiError("CART_ITEM_NOT_FOUND", "Cart item not found", 404) from exc


async def _get_cart_item(session: AsyncSession, cart: Cart, item_id: str) -> CartItem:
    item = await session.scalar(
        select(CartItem).where(CartItem.id == _parse_item_id(item_id), CartItem.cart_id == cart.id)
    )
    if item is None:
        raise ApiError("CART_ITEM_NOT_FOUND", "Cart item not found", 404)
    return item


async def _total_quantity_except(session: AsyncSession, cart: Cart, exclude_item_id: uuid.UUID | None) -> int:
    rows = (
        await session.execute(select(CartItem).where(CartItem.cart_id == cart.id))
    ).scalars().all()
    return sum(item.quantity for item in rows if exclude_item_id is None or item.id != exclude_item_id)


async def update_cart_item(session: AsyncSession, user: User, item_id: str, quantity: int) -> CartOut:
    cart = await get_or_create_cart(session, user.id, lock=True)
    item = await _get_cart_item(session, cart, item_id)
    dish = await session.get(Dish, item.dish_id)
    restaurant = await session.get(Restaurant, dish.restaurant_id)
    validate_orderable(dish, restaurant, user)
    if quantity > MAX_TOTAL_QUANTITY or quantity + await _total_quantity_except(session, cart, item.id) > MAX_TOTAL_QUANTITY:
        raise ApiError(
            "VALIDATION_ERROR",
            f"Total quantity in cart cannot exceed {MAX_TOTAL_QUANTITY}",
            422,
        )
    item.quantity = quantity
    item.unit_price = dish.price
    cart.updated_at = _now()
    await session.flush()
    state = await build_cart_state(session, cart, user)
    out = state.out
    await session.commit()
    return out


async def remove_cart_item(session: AsyncSession, user: User, item_id: str) -> CartOut:
    cart = await get_or_create_cart(session, user.id, lock=True)
    item = await _get_cart_item(session, cart, item_id)
    await session.delete(item)
    await session.flush()
    remaining = await load_cart_pairs(session, cart)
    if not remaining:
        cart.restaurant_id = None
    cart.updated_at = _now()
    state = await build_cart_state(session, cart, user)
    out = state.out
    await session.commit()
    return out


async def clear_cart(session: AsyncSession, user: User) -> CartOut:
    cart = await get_or_create_cart(session, user.id, lock=True)
    pairs = await load_cart_pairs(session, cart)
    for item, _ in pairs:
        await session.delete(item)
    cart.restaurant_id = None
    cart.updated_at = _now()
    await session.flush()
    state = await build_cart_state(session, cart, user)
    out = state.out
    await session.commit()
    return out
