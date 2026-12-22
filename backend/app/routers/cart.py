"""Cart endpoints: view, add/set/remove item, clear, and preview."""

from __future__ import annotations

from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import get_session
from app.models import User
from app.schemas.cart import AddCartItemIn, CartEnvelope, PreviewIn, UpdateCartItemIn
from app.schemas.order import PreviewOut
from app.security import get_current_user
from app.services import cart as cart_service
from app.services import confirmations as confirmations_service

router = APIRouter(prefix="/api", tags=["cart"])


@router.get("/cart", response_model=CartEnvelope)
async def view_cart(
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
) -> CartEnvelope:
    return CartEnvelope(cart=await cart_service.get_cart(session, user))


@router.post("/cart/items", response_model=CartEnvelope)
async def add_cart_item(
    payload: AddCartItemIn,
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
) -> CartEnvelope:
    cart = await cart_service.add_to_cart(
        session,
        user,
        payload.dish_id,
        quantity=payload.quantity,
        mode=payload.mode,
        replace_cart=payload.replace_cart,
    )
    return CartEnvelope(cart=cart)


@router.patch("/cart/items/{item_id}", response_model=CartEnvelope)
async def update_cart_item(
    item_id: str,
    payload: UpdateCartItemIn,
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
) -> CartEnvelope:
    cart = await cart_service.update_cart_item(session, user, item_id, payload.quantity)
    return CartEnvelope(cart=cart)


@router.delete("/cart/items/{item_id}", response_model=CartEnvelope)
async def remove_cart_item(
    item_id: str,
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
) -> CartEnvelope:
    cart = await cart_service.remove_cart_item(session, user, item_id)
    return CartEnvelope(cart=cart)


@router.delete("/cart", response_model=CartEnvelope)
async def clear_cart(
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
) -> CartEnvelope:
    return CartEnvelope(cart=await cart_service.clear_cart(session, user))


@router.post("/cart/preview", response_model=PreviewOut)
async def preview_order(
    payload: PreviewIn | None = None,
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
) -> PreviewOut:
    return await confirmations_service.preview_order(session, user)
