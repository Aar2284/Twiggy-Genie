"""Cart request/response schemas (cart snapshot, add/set/remove inputs)."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field

from app.schemas.common import VegType


class CartRestaurant(BaseModel):
    id: str
    name: str
    city: str
    cuisine: str
    is_open: bool
    accepting_orders: bool


class CartItemOut(BaseModel):
    item_id: str
    dish_id: str
    name: str
    veg_type: VegType
    jain_friendly: bool
    spice_level: int
    allergens: list[str]
    unit_price: int
    quantity: int
    line_total: int
    prep_minutes: int
    is_compatible: bool
    incompatibility_reasons: list[str]


class CartWarning(BaseModel):
    code: str
    message: str


class CartOut(BaseModel):
    cart_id: str
    restaurant: CartRestaurant | None
    items: list[CartItemOut]
    item_count: int
    subtotal: float
    delivery_fee: float
    total: float
    prep_minutes: int
    travel_minutes: int
    eta_minutes: int | None
    warnings: list[CartWarning]


class CartEnvelope(BaseModel):
    cart: CartOut


class AddCartItemIn(BaseModel):
    dish_id: str
    quantity: int = 1
    mode: Literal["add", "set", "remove"] = "add"
    replace_cart: bool = False


class UpdateCartItemIn(BaseModel):
    quantity: int = Field(ge=1, le=20)


class PreviewIn(BaseModel):
    note: str | None = None
