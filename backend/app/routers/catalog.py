"""Catalog endpoints: restaurant search, detail, and menu."""

from __future__ import annotations

from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import get_session
from app.models import User
from app.schemas.catalog import MenuOut, RestaurantEnvelope, SearchOut
from app.schemas.common import SortBy
from app.security import get_current_user
from app.services import catalog as catalog_service

router = APIRouter(prefix="/api/restaurants", tags=["catalog"])


@router.get("", response_model=SearchOut)
async def search_restaurants(
    city: str | None = None,
    q: str | None = None,
    cuisine: str | None = None,
    veg: bool | None = None,
    max_price: float | None = Query(default=None, ge=0),
    min_rating: float | None = Query(default=None, ge=0, le=5),
    max_eta_minutes: int | None = Query(default=None, ge=0),
    min_spice_level: int | None = Query(default=None, ge=1, le=5),
    exclude_terms: list[str] | None = Query(default=None),
    exclude: list[str] | None = Query(default=None),
    open_now: bool = True,
    sort_by: SortBy = "relevance",
    limit: int = Query(default=10, ge=1, le=50),
    offset: int = Query(default=0, ge=0),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
) -> SearchOut:
    return await catalog_service.search_restaurants(
        session,
        user,
        city=city,
        q=q,
        cuisine=cuisine,
        veg=veg,
        max_price=max_price,
        min_rating=min_rating,
        max_eta_minutes=max_eta_minutes,
        min_spice_level=min_spice_level,
        exclude_terms=[*(exclude_terms or []), *(exclude or [])],
        open_now=open_now,
        sort_by=sort_by,
        limit=limit,
        offset=offset,
    )


@router.get("/{restaurant_id}/menu", response_model=MenuOut)
async def get_menu(
    restaurant_id: str,
    search: str | None = None,
    max_price: float | None = Query(default=None, ge=0),
    min_spice_level: int | None = Query(default=None, ge=1, le=5),
    veg_type: str | None = Query(default=None, pattern="^(veg|egg|nonveg)$"),
    exclude_terms: list[str] | None = Query(default=None),
    exclude: list[str] | None = Query(default=None),
    compatible_only: bool = False,
    limit: int = Query(default=100, ge=1, le=200),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
) -> MenuOut:
    return await catalog_service.get_menu(
        session,
        user,
        restaurant_id,
        search=search,
        max_price=max_price,
        min_spice_level=min_spice_level,
        veg_type=veg_type,
        exclude_terms=[*(exclude_terms or []), *(exclude or [])],
        compatible_only=compatible_only,
        limit=limit,
    )


@router.get("/{restaurant_id}", response_model=RestaurantEnvelope)
async def get_restaurant(
    restaurant_id: str,
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
) -> RestaurantEnvelope:
    return await catalog_service.get_restaurant_detail(session, user, restaurant_id)
