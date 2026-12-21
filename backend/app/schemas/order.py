"""Preview and order schemas (Order, Preview, place/cancel payloads)."""

from __future__ import annotations

from datetime import datetime

from pydantic import BaseModel, Field

from app.schemas.cart import CartItemOut, CartRestaurant, CartWarning
from app.schemas.common import OrderState, VegType


class PreviewOut(BaseModel):
    confirmation_id: str
    expires_at: datetime
    expires_in_seconds: int
    restaurant: CartRestaurant
    items: list[CartItemOut]
    item_count: int
    subtotal: float
    delivery_fee: float
    total: float
    prep_minutes: int
    travel_minutes: int
    eta_minutes: int
    requires_extra_confirmation: bool
    over_budget_threshold: float
    delivery_address: str
    warnings: list[CartWarning]


class PlaceOrderIn(BaseModel):
    confirmation_id: str
    confirm_over_budget: bool = False


class OrderRestaurant(BaseModel):
    id: str
    name: str
    city: str
    cuisine: str


class OrderItemOut(BaseModel):
    dish_id: str
    name: str
    veg_type: VegType
    jain_friendly: bool
    spice_level: int
    allergens: list[str]
    quantity: int
    unit_price: int
    line_total: int
    prep_minutes: int


class TimelineStage(BaseModel):
    status: OrderState
    at: datetime


class OrderOut(BaseModel):
    id: str
    restaurant: OrderRestaurant
    status: OrderState
    placed_at: datetime
    eta_minutes: int
    prep_minutes: int
    travel_minutes: int
    cancelled_at: datetime | None
    can_cancel: bool
    next_status: OrderState | None
    next_transition_at: datetime | None
    timeline: list[TimelineStage]
    items: list[OrderItemOut]
    item_count: int
    subtotal: float
    delivery_fee: float
    total: float
    delivery_address: str
    over_budget_acknowledged: bool
    confirmation_id: str


class OrderEnvelope(BaseModel):
    order: OrderOut


class OrdersListOut(BaseModel):
    orders: list[OrderOut]
    total: int
