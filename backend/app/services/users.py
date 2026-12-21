"""Signup, login, eval token, profile updates, and cart purge."""

from __future__ import annotations

import secrets
import uuid
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import CITY_CENTERS
from app.models import Cart, CartItem, Dish, User
from app.schemas.auth import (
    AuthOut,
    EvalTokenIn,
    EvalTokenOut,
    ProfilePatch,
    SignupIn,
    UserEnvelope,
    UserOut,
)
from app.schemas.common import ApiError
from app.security import create_access_token, hash_password, verify_password
from app.services.guardrails import check_dish


def user_out(user: User) -> UserOut:
    return UserOut(
        id=str(user.id),
        email=user.email,
        name=user.name,
        phone=user.phone,
        address=user.address,
        city=user.city,
        lat=float(user.lat),
        lng=float(user.lng),
        diet=user.diet,
        allergens=list(user.allergens or []),
        budget=float(user.budget),
        is_eval=user.is_eval,
        created_at=user.created_at,
    )


def _new_user(
    *,
    email: str,
    password: str,
    name: str,
    address: str,
    city: str,
    diet: str,
    allergens: list[str],
    budget: float,
    lat: float | None = None,
    lng: float | None = None,
    is_eval: bool = False,
) -> User:
    center_lat, center_lng = CITY_CENTERS[city]
    return User(
        id=uuid.uuid4(),
        email=email.lower(),
        password_hash=hash_password(password),
        name=name,
        phone=None,
        address=address,
        city=city,
        lat=center_lat if lat is None else lat,
        lng=center_lng if lng is None else lng,
        diet=diet,
        allergens=allergens,
        budget=Decimal(str(budget)),
        is_eval=is_eval,
    )


async def signup(session: AsyncSession, payload: SignupIn) -> AuthOut:
    email = str(payload.email).lower()
    if await session.scalar(select(User.id).where(User.email == email)):
        raise ApiError("EMAIL_TAKEN", "Email already registered", 409)
    user = _new_user(
        email=email,
        password=payload.password,
        name=payload.name,
        address=payload.address,
        city=payload.city,
        diet=payload.diet,
        allergens=payload.allergens,
        budget=payload.budget,
        lat=payload.lat,
        lng=payload.lng,
    )
    session.add(user)
    await session.flush()
    out = AuthOut(token=create_access_token(user.id), user=user_out(user))
    await session.commit()
    return out


async def login(session: AsyncSession, email: str, password: str) -> AuthOut:
    user = await session.scalar(select(User).where(User.email == email.lower()))
    unauthorized = ApiError("UNAUTHORIZED", "Invalid email or password", 401)
    if user is None or not verify_password(password, user.password_hash):
        raise unauthorized
    return AuthOut(token=create_access_token(user.id, is_eval=user.is_eval), user=user_out(user))


async def create_eval_user(session: AsyncSession, payload: EvalTokenIn) -> EvalTokenOut:
    profile = {
        "diet": payload.diet,
        "allergens": payload.allergens,
        "city": payload.city,
        "budget": payload.budget,
    }
    user = _new_user(
        email=f"eval+{uuid.uuid4().hex}@twiggy.test",
        password=secrets.token_urlsafe(24),
        name="Eval User",
        address=f"Eval User, {payload.city}",
        city=payload.city,
        diet=payload.diet,
        allergens=payload.allergens,
        budget=payload.budget,
        is_eval=True,
    )
    session.add(user)
    await session.flush()
    token = create_access_token(user.id, is_eval=True)
    out = EvalTokenOut(token=token, user_id=str(user.id), profile=profile)
    await session.commit()
    return out


async def update_profile(session: AsyncSession, user: User, patch: ProfilePatch) -> UserEnvelope:
    data = patch.model_dump(exclude_unset=True)
    city_changed = "city" in data and data["city"] != user.city

    for field in ("name", "phone", "address", "city", "diet", "allergens", "budget"):
        if field in data:
            value = data[field]
            if field == "budget" and value is not None:
                value = Decimal(str(value))
            setattr(user, field, value)

    if data.get("lat") is not None:
        user.lat = data["lat"]
    if data.get("lng") is not None:
        user.lng = data["lng"]
    if city_changed and data.get("lat") is None and data.get("lng") is None:
        user.lat, user.lng = CITY_CENTERS[user.city]

    if "diet" in data or "allergens" in data:
        cart = await session.scalar(select(Cart).where(Cart.user_id == user.id))
        if cart is not None:
            items = (await session.execute(select(CartItem).where(CartItem.cart_id == cart.id))).scalars().all()
            for item in items:
                dish = await session.get(Dish, item.dish_id)
                compatible, _ = check_dish(dish, user)
                if not compatible:
                    await session.delete(item)
            await session.flush()
            remaining = await session.scalar(select(CartItem.id).where(CartItem.cart_id == cart.id).limit(1))
            if remaining is None:
                cart.restaurant_id = None

    await session.flush()
    out = UserEnvelope(user=user_out(user))
    await session.commit()
    return out
