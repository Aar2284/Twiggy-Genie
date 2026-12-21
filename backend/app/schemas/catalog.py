"""Catalog request/response schemas (restaurant search, detail, menu)."""

from __future__ import annotations

from pydantic import BaseModel

from app.schemas.common import UserContext, VegType


class DishOut(BaseModel):
    id: str
    restaurant_id: str
    name: str
    veg_type: VegType
    jain_friendly: bool
    spice_level: int
    allergens: list[str]
    price: int
    prep_minutes: int
    rating: float
    is_compatible: bool
    incompatibility_reasons: list[str]
    eta_minutes: int


class RestaurantMini(BaseModel):
    id: str
    name: str
    city: str
    cuisine: str
    is_open: bool
    accepting_orders: bool


class RestaurantOut(BaseModel):
    id: str
    name: str
    city: str
    cuisine: str
    description: str
    rating: float
    price_band: int
    open_hours: str
    is_open: bool
    accepting_orders: bool
    lat: float
    lng: float
    distance_km: float
    prep_minutes: int
    travel_minutes: int
    eta_minutes: int
    matching_dishes: list[DishOut] = []


class RestaurantEnvelope(BaseModel):
    restaurant: RestaurantOut


class SearchOut(BaseModel):
    restaurants: list[RestaurantOut]
    total: int
    user_context: UserContext


class MenuOut(BaseModel):
    restaurant: RestaurantOut
    dishes: list[DishOut]
    total_dishes: int
    compatible_count: int
    user_context: UserContext
