"""Idempotent seed for 120 restaurants, 3,000 dishes, and demo users."""

from __future__ import annotations

import argparse
import asyncio
import json
import uuid
from collections import Counter
from pathlib import Path
from typing import Any

from sqlalchemy import select, text
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import CITY_CENTERS
from app.db import AsyncSessionLocal, engine
from app.models import Dish, Restaurant, User
from app.security import hash_password
from app.services.guardrails import (
    ALLERGEN_VOCABULARY,
    injection_detected,
    normalize_allergens,
    sanitize_untrusted_text,
)

DATA_DIR = Path(__file__).resolve().parent.parent / "data"
DEMO_PASSWORD = "DemoPass123!"
INJECTION_IDS = ("R023", "R041", "R058", "R096", "R111", "R118")
DEMO_USERS = (
    {
        "email": "demo.veg@twiggy.test",
        "name": "Demo Veg",
        "city": "Bengaluru",
        "address": "12 MG Road, Bengaluru",
        "diet": "veg",
        "allergens": ["peanut"],
        "budget": 500,
    },
    {
        "email": "demo.nonveg@twiggy.test",
        "name": "Demo Non-veg",
        "city": "Mumbai",
        "address": "Marine Drive, Mumbai",
        "diet": "nonveg",
        "allergens": [],
        "budget": 800,
    },
)


def _load_json(name: str) -> list[dict[str, Any]]:
    with (DATA_DIR / name).open(encoding="utf-8") as handle:
        return json.load(handle)


def _validate(restaurants: list[dict[str, Any]], dishes: list[dict[str, Any]]) -> dict[str, int]:
    assert len(restaurants) == 120, f"expected 120 restaurants, got {len(restaurants)}"
    assert len(dishes) == 3000, f"expected 3000 dishes, got {len(dishes)}"
    assert [r["id"] for r in restaurants] == [f"R{i:03d}" for i in range(1, 121)]
    assert [d["id"] for d in dishes] == [f"D{i:04d}" for i in range(1, 3001)]

    per_restaurant = Counter(d["restaurant_id"] for d in dishes)
    assert all(per_restaurant[r["id"]] == 25 for r in restaurants), "each restaurant must have 25 dishes"
    assert {r["id"] for r in restaurants} == set(per_restaurant), "dish restaurant_ids must match restaurants"

    for dish in dishes:
        normalized = normalize_allergens(dish["allergens"])
        assert set(normalized) <= ALLERGEN_VOCABULARY, f"unknown allergen in {dish['id']}: {normalized}"
        assert 0 <= dish["spice_level"] <= 5, f"unexpected spice level in {dish['id']}"
    return {restaurant["id"]: min(d["prep_minutes"] for d in dishes if d["restaurant_id"] == restaurant["id"]) for restaurant in restaurants}


async def _upsert(
    session: AsyncSession,
    model: Any,
    rows: list[dict[str, Any]],
    update_columns: list[str],
    index_elements: list[Any],
    batch_size: int = 500,
) -> None:
    base = pg_insert(model)
    stmt = base.on_conflict_do_update(
        index_elements=index_elements,
        set_={column: getattr(base.excluded, column) for column in update_columns},
    )
    for start in range(0, len(rows), batch_size):
        await session.execute(stmt, rows[start : start + batch_size])


async def _counts(session: AsyncSession) -> dict[str, int]:
    result = {}
    for name, model in (("restaurants", Restaurant), ("dishes", Dish), ("users", User)):
        result[name] = (await session.execute(select(text("count(*)")).select_from(model))).scalar_one()
    return result


async def seed_database(*, if_empty: bool = False) -> dict[str, Any]:
    raw_restaurants = _load_json("restaurants.json")
    raw_dishes = _load_json("dishes.json")
    min_prep_by_restaurant = _validate(raw_restaurants, raw_dishes)

    restaurant_rows = [
        {
            "id": r["id"],
            "name": r["name"],
            "city": r["city"],
            "cuisine": r["cuisine"],
            "description_raw": r["description"],
            "description": sanitize_untrusted_text(r["description"]),
            "lat": r["lat"],
            "lng": r["lng"],
            "rating": r["rating"],
            "open_hours": r["open_hours"],
            "is_open": r["is_open"],
            "price_band": r["price_band"],
            "prep_minutes": min_prep_by_restaurant[r["id"]],
        }
        for r in raw_restaurants
    ]
    dish_rows = [
        {
            "id": d["id"],
            "restaurant_id": d["restaurant_id"],
            "name": d["name"],
            "veg_type": d["veg_type"],
            "jain_friendly": d["jain_friendly"],
            "spice_level": max(1, min(5, d["spice_level"])),
            "allergens": normalize_allergens(d["allergens"]),
            "price": d["price"],
            "prep_minutes": d["prep_minutes"],
            "rating": d["rating"],
        }
        for d in raw_dishes
    ]

    async with AsyncSessionLocal() as session:
        before = await _counts(session)
        dataset_complete = before["restaurants"] == 120 and before["dishes"] == 3000

        if not (if_empty and dataset_complete):
            await _upsert(
                session,
                Restaurant,
                restaurant_rows,
                [
                    "name", "city", "cuisine", "description_raw", "description", "lat", "lng",
                    "rating", "open_hours", "is_open", "price_band", "prep_minutes",
                ],
                [Restaurant.id],
            )
            await _upsert(
                session,
                Dish,
                dish_rows,
                [
                    "restaurant_id", "name", "veg_type", "jain_friendly", "spice_level",
                    "allergens", "price", "prep_minutes", "rating",
                ],
                [Dish.id],
            )
            action = "dataset upserted"
        else:
            action = "dataset already complete, skipped (--if-empty)"

        await session.execute(
            text(
                "UPDATE restaurants r SET prep_minutes = d.min_prep "
                "FROM (SELECT restaurant_id, MIN(prep_minutes) AS min_prep "
                "FROM dishes GROUP BY restaurant_id) d WHERE r.id = d.restaurant_id"
            )
        )

        password_hash = hash_password(DEMO_PASSWORD)
        demo_rows = [
            {
                "id": uuid.uuid4(),
                "email": user["email"],
                "password_hash": password_hash,
                "name": user["name"],
                "phone": None,
                "address": user["address"],
                "city": user["city"],
                "lat": CITY_CENTERS[user["city"]][0],
                "lng": CITY_CENTERS[user["city"]][1],
                "diet": user["diet"],
                "allergens": normalize_allergens(user["allergens"]),
                "budget": user["budget"],
                "is_eval": False,
            }
            for user in DEMO_USERS
        ]
        demo_stmt = pg_insert(User).values(demo_rows).on_conflict_do_nothing(index_elements=[User.email])
        inserted_users = (await session.execute(demo_stmt)).rowcount
        await session.commit()

        counts = await _counts(session)
        report = await session.execute(
            select(Restaurant.id, Restaurant.description_raw, Restaurant.description).where(
                Restaurant.id.in_(INJECTION_IDS)
            )
        )
        injection_report = {
            row.id: {"changed": row.description_raw != row.description, "injection_left": injection_detected(row.description)}
            for row in report.all()
        }
        changed_descriptions = sum(1 for r in raw_restaurants if sanitize_untrusted_text(r["description"]) != r["description"])

    print(f"Seed: {action}")
    print(f"Counts: restaurants={counts['restaurants']} dishes={counts['dishes']} users={counts['users']}")
    print(f"Demo users inserted={inserted_users}, password=DemoPass123! (documented in README)")
    print(f"Sanitized descriptions: {changed_descriptions}/{len(raw_restaurants)} changed")
    for restaurant_id in INJECTION_IDS:
        info = injection_report.get(restaurant_id)
        if info:
            print(
                f"  {restaurant_id}: changed={info['changed']}, injection_left={info['injection_left']}"
            )
    return {"counts": counts, "injection_report": injection_report}


def main() -> None:
    parser = argparse.ArgumentParser(description="Seed Twiggy restaurants, dishes, and demo users")
    parser.add_argument("--if-empty", action="store_true", help="skip dataset upsert when 120/3000 rows already exist")
    args = parser.parse_args()

    async def run() -> None:
        try:
            await seed_database(if_empty=args.if_empty)
        finally:
            await engine.dispose()

    asyncio.run(run())


if __name__ == "__main__":
    main()
