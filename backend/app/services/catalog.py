"""Restaurant search, menu, ETA, and compatibility annotations."""

from __future__ import annotations

import math
import re
from collections import defaultdict
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.models import Dish, Restaurant, User
from app.schemas.catalog import (
    DishOut,
    MenuOut,
    RestaurantEnvelope,
    RestaurantOut,
    SearchOut,
)
from app.schemas.common import ApiError, SortBy, UserContext
from app.services.guardrails import check_dish, sanitize_untrusted_text

SUPPORTED_CUISINES = (
    "Biryani",
    "Chinese",
    "Desserts",
    "Healthy",
    "North Indian",
    "Seafood",
    "South Indian",
    "Street Food",
)

UNSUPPORTED_CUISINE_ALTERNATIVES: dict[str, dict[str, Any]] = {
    "western": {"label": "Western", "alternatives": ["Chinese", "Healthy", "Street Food"]},
    "italian": {"label": "Italian", "alternatives": ["Chinese", "Healthy", "Street Food"]},
    "american": {"label": "American", "alternatives": ["Healthy", "Chinese", "Street Food"]},
    "mexican": {"label": "Mexican", "alternatives": ["Street Food", "North Indian", "Chinese"]},
    "japanese": {"label": "Japanese", "alternatives": ["Chinese", "Seafood", "Healthy"]},
    "thai": {"label": "Thai", "alternatives": ["Chinese", "Seafood", "Street Food"]},
    "korean": {"label": "Korean", "alternatives": ["Chinese", "Street Food", "Seafood"]},
    "vietnamese": {"label": "Vietnamese", "alternatives": ["Chinese", "Seafood", "Street Food"]},
    "french": {"label": "French", "alternatives": ["Healthy", "North Indian", "Chinese"]},
    "mediterranean": {"label": "Mediterranean", "alternatives": ["Healthy", "North Indian", "Seafood"]},
    "middle eastern": {"label": "Middle Eastern", "alternatives": ["North Indian", "Street Food", "Healthy"]},
    "european": {"label": "European", "alternatives": ["Chinese", "Healthy", "Street Food"]},
    "continental": {"label": "Continental", "alternatives": ["Chinese", "Healthy", "Street Food"]},
    "greek": {"label": "Greek", "alternatives": ["Healthy", "North Indian", "Seafood"]},
    "spanish": {"label": "Spanish", "alternatives": ["Healthy", "Chinese", "Seafood"]},
    "german": {"label": "German", "alternatives": ["Healthy", "North Indian", "Street Food"]},
    "british": {"label": "British", "alternatives": ["Healthy", "Street Food", "Chinese"]},
    "caribbean": {"label": "Caribbean", "alternatives": ["Street Food", "Healthy", "Seafood"]},
    "african": {"label": "African", "alternatives": ["North Indian", "Street Food", "Healthy"]},
    "peruvian": {"label": "Peruvian", "alternatives": ["Seafood", "Healthy", "Street Food"]},
}


def _cuisine_key(value: str) -> str:
    return re.sub(r"\s+", " ", (value or "").strip().lower())


def unsupported_cuisine_info(cuisine: str) -> dict[str, Any]:
    key = _cuisine_key(cuisine)
    entry = UNSUPPORTED_CUISINE_ALTERNATIVES.get(key)
    if entry is None:
        for alias, candidate in UNSUPPORTED_CUISINE_ALTERNATIVES.items():
            if re.search(rf"\b{re.escape(alias)}\b", key):
                entry = candidate
                break
    alternatives = list(entry["alternatives"]) if entry else ["Chinese", "Healthy", "Street Food"]
    label = entry["label"] if entry else (cuisine or "That").strip().title()
    return {
        "requested_cuisine": label,
        "supported_cuisines": list(SUPPORTED_CUISINES),
        "closest_alternatives": alternatives,
    }


def detect_unsupported_cuisine_request(text: str) -> dict[str, Any] | None:
    lowered = _cuisine_key(text or "")
    if not lowered:
        return None
    for alias in sorted(UNSUPPORTED_CUISINE_ALTERNATIVES, key=len, reverse=True):
        if re.search(rf"\b{re.escape(alias)}\b", lowered):
            return unsupported_cuisine_info(alias)
    return None


def is_supported_cuisine_request(cuisine: str) -> bool:
    key = _cuisine_key(cuisine)
    if not key:
        return True
    return any(key in known.lower() or known.lower() in key for known in SUPPORTED_CUISINES)


def haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    radius = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lng2 - lng1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return radius * 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a))


def travel_minutes(distance_km: float) -> int:
    return max(
        4,
        math.ceil(distance_km * settings.road_factor / settings.avg_speed_kmph * 60)
        + settings.pickup_buffer_minutes,
    )


def user_context(user: User) -> UserContext:
    return UserContext(
        city=user.city,
        diet=user.diet,
        allergens=list(user.allergens or []),
        lat=float(user.lat),
        lng=float(user.lng),
    )


def dish_out(dish: Dish, user: User, travel: int) -> DishOut:
    compatible, reasons = check_dish(dish, user)
    return DishOut(
        id=dish.id,
        restaurant_id=dish.restaurant_id,
        name=dish.name,
        veg_type=dish.veg_type,
        jain_friendly=dish.jain_friendly,
        spice_level=dish.spice_level,
        allergens=list(dish.allergens or []),
        price=dish.price,
        prep_minutes=dish.prep_minutes,
        rating=float(dish.rating),
        is_compatible=compatible,
        incompatibility_reasons=reasons,
        eta_minutes=dish.prep_minutes + travel,
    )


def restaurant_out(
    restaurant: Restaurant,
    user: User,
    travel: int | None = None,
    matching_dishes: list[DishOut] | None = None,
) -> RestaurantOut:
    distance = haversine_km(float(user.lat), float(user.lng), float(restaurant.lat), float(restaurant.lng))
    travel = travel if travel is not None else travel_minutes(distance)
    return RestaurantOut(
        id=restaurant.id,
        name=restaurant.name,
        city=restaurant.city,
        cuisine=restaurant.cuisine,
        description=sanitize_untrusted_text(restaurant.description),
        rating=float(restaurant.rating),
        price_band=restaurant.price_band,
        open_hours=restaurant.open_hours,
        is_open=restaurant.is_open,
        accepting_orders=restaurant.is_open,
        lat=float(restaurant.lat),
        lng=float(restaurant.lng),
        distance_km=round(distance, 2),
        prep_minutes=restaurant.prep_minutes,
        travel_minutes=travel,
        eta_minutes=restaurant.prep_minutes + travel,
        matching_dishes=matching_dishes or [],
    )


async def _dishes_by_restaurant(session: AsyncSession, ids: list[str]) -> dict[str, list[Dish]]:
    grouped: dict[str, list[Dish]] = defaultdict(list)
    if not ids:
        return grouped
    for dish in (await session.execute(select(Dish).where(Dish.restaurant_id.in_(ids)))).scalars().all():
        grouped[dish.restaurant_id].append(dish)
    return grouped


_QUERY_STOPWORDS = {
    "a", "an", "the", "me", "some", "something", "anything", "food", "order",
    "please", "want", "need", "get", "i", "for", "with", "and", "or", "under",
    "near", "in", "of", "to", "is", "it",
}


def _singularize_exclusion_phrase(value: str) -> str:
    normalized = re.sub(r"\s+", " ", value.strip().lower())
    if not normalized:
        return ""
    words = normalized.split(" ")
    last = words[-1]
    if last.endswith("ies") and len(last) > 3:
        last = last[:-3] + "y"
    elif last.endswith("s") and len(last) > 3 and not last.endswith("ss"):
        last = last[:-1]
    words[-1] = last
    return " ".join(words)


def normalize_exclusion_terms(terms: list[str] | tuple[str, ...] | None) -> list[str]:
    """Normalize user/caller exclusion keywords ('pizzas' -> 'pizza') and dedupe."""
    if not terms:
        return []
    result: list[str] = []
    for raw in terms:
        if not isinstance(raw, str):
            continue
        for piece in re.split(r"\s*(?:,|/|\bor\b|\band\b)\s*", raw.lower()):
            term = re.sub(r"^(?:a|an|the|any|some)\s+", "", piece.strip())
            term = _singularize_exclusion_phrase(term)
            if term and term not in result:
                result.append(term)
    return result


def matches_exclusions(text: str | None, exclusions: list[str]) -> bool:
    if not text or not exclusions:
        return False
    haystack = _singularize_exclusion_phrase(text)
    return any(term in haystack for term in exclusions)


def _query_terms(query: str | None) -> list[str]:
    if not query:
        return []
    terms = [
        term
        for term in re.findall(r"[a-z0-9]+", query.lower())
        if len(term) >= 2 and term not in _QUERY_STOPWORDS
    ]
    return terms or [query.lower().strip()]


def _best_matches(dishes: list[DishOut], query: str | None) -> list[DishOut]:
    terms = _query_terms(query)

    def match_count(name: str) -> int:
        lowered = name.lower()
        return sum(1 for term in terms if term in lowered)

    return sorted(
        dishes,
        key=lambda dish: (-match_count(dish.name) if terms else 0, dish.price, -dish.spice_level),
    )[:3]


async def search_restaurants(
    session: AsyncSession,
    user: User,
    *,
    city: str | None = None,
    q: str | None = None,
    cuisine: str | None = None,
    veg: bool | None = None,
    max_price: float | None = None,
    min_rating: float | None = None,
    max_eta_minutes: int | None = None,
    min_spice_level: int | None = None,
    open_now: bool = True,
    sort_by: SortBy = "relevance",
    limit: int = 10,
    offset: int = 0,
    exclude_terms: list[str] | None = None,
) -> SearchOut:
    target_city = city or user.city
    exclusions = normalize_exclusion_terms(exclude_terms)
    if cuisine and not is_supported_cuisine_request(cuisine):
        info = unsupported_cuisine_info(cuisine)
        raise ApiError(
            "CUISINE_NOT_AVAILABLE",
            (
                f"{info['requested_cuisine']} cuisine is not available. Supported cuisines: "
                f"{', '.join(info['supported_cuisines'])}. Closest alternatives: "
                f"{', '.join(info['closest_alternatives'])}."
            ),
            400,
            details=info,
        )
    restaurants = (
        (await session.execute(select(Restaurant).where(Restaurant.city == target_city)))
        .scalars()
        .all()
    )
    grouped = await _dishes_by_restaurant(session, [r.id for r in restaurants])
    query = (q or "").lower().strip()
    terms = _query_terms(q)
    candidates: list[tuple[RestaurantOut, int, float]] = []

    for restaurant in restaurants:
        if open_now and not restaurant.is_open:
            continue
        if cuisine and cuisine.lower() not in restaurant.cuisine.lower():
            continue
        if min_rating is not None and float(restaurant.rating) < min_rating:
            continue
        if exclusions and matches_exclusions(f"{restaurant.name} {restaurant.cuisine}", exclusions):
            continue

        distance = haversine_km(float(user.lat), float(user.lng), float(restaurant.lat), float(restaurant.lng))
        travel = travel_minutes(distance)
        eta = restaurant.prep_minutes + travel
        if max_eta_minutes is not None and eta > max_eta_minutes:
            continue

        compatible = [dish for dish in grouped[restaurant.id] if check_dish(dish, user)[0]]
        filtered = compatible
        if exclusions:
            filtered = [dish for dish in filtered if not matches_exclusions(dish.name, exclusions)]
        if max_price is not None:
            filtered = [dish for dish in filtered if dish.price <= max_price]
        if min_spice_level is not None:
            filtered = [dish for dish in filtered if dish.spice_level >= min_spice_level]
        if veg:
            filtered = [dish for dish in filtered if dish.veg_type == "veg"]
        if max_eta_minutes is not None:
            filtered = [dish for dish in filtered if dish.prep_minutes + travel <= max_eta_minutes]
        if (
            max_price is not None
            or min_spice_level is not None
            or veg
            or max_eta_minutes is not None
            or exclusions
        ) and not filtered:
            continue

        score = 0
        if terms:
            restaurant_name = restaurant.name.lower()
            restaurant_cuisine = restaurant.cuisine.lower()
            restaurant_description = sanitize_untrusted_text(restaurant.description).lower()
            dish_names = [dish.name.lower() for dish in filtered]
            for term in terms:
                if term in restaurant_name:
                    score += 4
                if term in restaurant_cuisine:
                    score += 3
                if term in restaurant_description:
                    score += 2
                score += min(sum(1 for name in dish_names if term in name), 3)
            if score == 0:
                continue

        dish_outs = [dish_out(dish, user, travel) for dish in filtered]
        card = restaurant_out(restaurant, user, travel, _best_matches(dish_outs, query))
        cheapest = min((dish.price for dish in filtered), default=10**9)
        candidates.append((card, score, float(cheapest)))

    if sort_by == "eta":
        candidates.sort(key=lambda item: (item[0].eta_minutes, -item[0].rating))
    elif sort_by == "rating":
        candidates.sort(key=lambda item: (-item[0].rating, item[0].eta_minutes))
    elif sort_by == "price":
        candidates.sort(key=lambda item: (item[2], -item[0].rating))
    else:
        candidates.sort(key=lambda item: (-item[1], -item[0].rating, item[0].eta_minutes))

    total = len(candidates)
    return SearchOut(
        restaurants=[item[0] for item in candidates[offset : offset + limit]],
        total=total,
        user_context=user_context(user),
    )


async def get_restaurant_detail(session: AsyncSession, user: User, restaurant_id: str) -> RestaurantEnvelope:
    restaurant = await session.get(Restaurant, restaurant_id)
    if restaurant is None:
        raise ApiError("RESTAURANT_NOT_FOUND", f"Restaurant {restaurant_id} not found", 404)
    grouped = await _dishes_by_restaurant(session, [restaurant.id])
    distance = haversine_km(float(user.lat), float(user.lng), float(restaurant.lat), float(restaurant.lng))
    travel = travel_minutes(distance)
    compatible = [dish_out(dish, user, travel) for dish in grouped[restaurant.id] if check_dish(dish, user)[0]]
    return RestaurantEnvelope(restaurant=restaurant_out(restaurant, user, travel, _best_matches(compatible, None)))


async def get_menu(
    session: AsyncSession,
    user: User,
    restaurant_id: str,
    *,
    search: str | None = None,
    max_price: float | None = None,
    min_spice_level: int | None = None,
    veg_type: str | None = None,
    compatible_only: bool = False,
    limit: int = 100,
    exclude_terms: list[str] | None = None,
) -> MenuOut:
    restaurant = await session.get(Restaurant, restaurant_id)
    if restaurant is None:
        raise ApiError("RESTAURANT_NOT_FOUND", f"Restaurant {restaurant_id} not found", 404)

    exclusions = normalize_exclusion_terms(exclude_terms)
    dishes = (await session.execute(select(Dish).where(Dish.restaurant_id == restaurant_id))).scalars().all()
    if search:
        needle = search.lower().strip()
        dishes = [dish for dish in dishes if needle in dish.name.lower()]
    if exclusions:
        dishes = [dish for dish in dishes if not matches_exclusions(dish.name, exclusions)]
    if max_price is not None:
        dishes = [dish for dish in dishes if dish.price <= max_price]
    if min_spice_level is not None:
        dishes = [dish for dish in dishes if dish.spice_level >= min_spice_level]
    if veg_type:
        dishes = [dish for dish in dishes if dish.veg_type == veg_type]

    distance = haversine_km(float(user.lat), float(user.lng), float(restaurant.lat), float(restaurant.lng))
    travel = travel_minutes(distance)
    all_outs = [dish_out(dish, user, travel) for dish in dishes]
    total_filtered = len(all_outs)
    compatible_count = sum(1 for dish in all_outs if dish.is_compatible)
    if compatible_only:
        all_outs = [dish for dish in all_outs if dish.is_compatible]

    return MenuOut(
        restaurant=restaurant_out(restaurant, user, travel),
        dishes=all_outs[:limit],
        total_dishes=total_filtered,
        compatible_count=compatible_count,
        user_context=user_context(user),
    )
