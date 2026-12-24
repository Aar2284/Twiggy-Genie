"""Typed MCP tool input/output models for the 8 Twiggy tools."""

from __future__ import annotations

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, Field

from app.schemas.cart import CartItemOut, CartOut, CartRestaurant, CartWarning
from app.schemas.catalog import DishOut, RestaurantOut
from app.schemas.common import SortBy, UserContext, VegType
from app.schemas.order import OrderOut


class SearchRestaurantsInput(BaseModel):
    query: str | None = Field(
        default=None,
        description="Free-text name keywords, e.g. 'biryani', 'dosa', 'Chaat'; use min_spice_level for spicy",
    )
    city: str | None = Field(default=None, description="City filter; defaults to the user's city")
    cuisine: str | None = Field(default=None, description="Cuisine, e.g. Biryani, Chinese, Desserts, South Indian")
    veg: bool | None = Field(default=None, description="If true, require at least one veg dish")
    max_price: float | None = Field(default=None, ge=0, description="Maximum price per dish in rupees")
    min_rating: float | None = Field(default=None, ge=0, le=5)
    max_eta_minutes: int | None = Field(default=None, ge=0)
    min_spice_level: int | None = Field(default=None, ge=1, le=5)
    exclude_terms: list[str] = Field(
        default_factory=list,
        description=(
            "Dish/restaurant/cuisine keywords to exclude from results, e.g. ['pizza', 'burger'] for "
            "'avoid pizzas or burgers'. Matching dishes are removed and matching restaurants are skipped."
        ),
    )
    open_now: bool = Field(default=True, description="True hides closed restaurants; false includes them")
    sort_by: SortBy = "relevance"
    limit: int = Field(default=10, ge=1, le=20)


class GetMenuInput(BaseModel):
    restaurant_id: str = Field(description="Restaurant id such as R001")
    search: str | None = Field(default=None, description="Filter dishes by name")
    max_price: float | None = Field(default=None, ge=0)
    min_spice_level: int | None = Field(default=None, ge=1, le=5)
    veg_type: VegType | None = None
    exclude_terms: list[str] = Field(
        default_factory=list,
        description="Dish keywords to omit from the menu, e.g. ['pizza', 'burger'].",
    )
    compatible_only: bool = Field(default=False, description="If true, return only dishes compatible with the user's diet/allergens")
    limit: int = Field(default=100, ge=1, le=200)


class AddToCartInput(BaseModel):
    dish_id: str = Field(description="Dish id such as D0001")
    quantity: int = Field(default=1, description="Quantity 1-20 for add/set; ignored for remove")
    mode: Literal["add", "set", "remove"] = Field(
        default="add",
        description="add increments quantity, set sets exact quantity, remove deletes the dish line",
    )
    replace_cart: bool = Field(default=False, description="Clear the cart (after validating this dish) before adding")


class ViewCartInput(BaseModel):
    pass


class PreviewOrderInput(BaseModel):
    note: str | None = None


class PlaceOrderInput(BaseModel):
    confirmation_id: str = Field(description="confirmation_id returned by preview_order")
    confirm_over_budget: bool = Field(
        default=False,
        description="Set true ONLY after the user explicitly confirms again when total exceeds Rs 2,000",
    )


class TrackOrderInput(BaseModel):
    order_id: str


class CancelOrderInput(BaseModel):
    order_id: str


class SearchRestaurantsOutput(BaseModel):
    ok: Literal[True] = True
    restaurants: list[RestaurantOut]
    applied_filters: dict[str, Any]
    user_context: UserContext


class GetMenuOutput(BaseModel):
    ok: Literal[True] = True
    restaurant: RestaurantOut
    dishes: list[DishOut]
    total_dishes: int
    compatible_count: int
    user_context: UserContext


class CartOutput(BaseModel):
    ok: Literal[True] = True
    cart: CartOut


class PreviewOrderOutput(BaseModel):
    ok: Literal[True] = True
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


class OrderOutput(BaseModel):
    ok: Literal[True] = True
    order: OrderOut
