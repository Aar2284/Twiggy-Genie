from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone

import httpx
import jwt

from app.config import CITY_CENTERS, settings
from tests.helpers import new_eval_user


async def test_health(client: httpx.AsyncClient):
    response = await client.get("/api/health")
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ok" and body["db"] == "ok" and "version" in body and "time" in body


async def test_eval_token_contract_creates_fresh_users(client: httpx.AsyncClient):
    headers, token, user_id = await new_eval_user(
        client, diet="veg", allergens=["Peanuts"], city="Bengaluru", budget=300
    )
    assert token and user_id
    me = await client.get("/api/auth/me", headers=headers)
    assert me.status_code == 200
    user = me.json()["user"]
    assert user["diet"] == "veg"
    assert user["allergens"] == ["peanut"]
    assert user["city"] == "Bengaluru"
    assert user["budget"] == 300
    assert user["is_eval"] is True

    _, _, other_id = await new_eval_user(client, diet="jain", city="Mumbai")
    assert other_id != user_id


async def test_eval_token_validation_error_shape(client: httpx.AsyncClient):
    for payload in (
        {"diet": "keto"},
        {"diet": "veg", "city": "Atlantis"},
        {"diet": "veg", "budget": -1},
    ):
        response = await client.post("/api/eval/token", json=payload)
        assert response.status_code == 422
        assert response.json()["error"]["code"] == "VALIDATION_ERROR"


async def test_signup_login_profile_and_cart_purge(client: httpx.AsyncClient):
    email = f"signup-{uuid.uuid4().hex[:10]}@example.com"
    signup_body = {
        "email": email,
        "password": "DemoPass123!",
        "name": "Test User",
        "address": "1 Test Street",
        "city": "Bengaluru",
        "diet": "nonveg",
        "allergens": [],
        "budget": 500,
    }
    response = await client.post("/api/auth/signup", json=signup_body)
    assert response.status_code == 201
    token = response.json()["token"]
    headers = {"Authorization": f"Bearer {token}"}

    duplicate = await client.post("/api/auth/signup", json=signup_body)
    assert duplicate.status_code == 409
    assert duplicate.json()["error"]["code"] == "EMAIL_TAKEN"

    wrong = await client.post("/api/auth/login", json={"email": email, "password": "wrong-pass"})
    assert wrong.status_code == 401
    assert wrong.json()["error"]["code"] == "UNAUTHORIZED"

    login = await client.post("/api/auth/login", json={"email": email, "password": "DemoPass123!"})
    assert login.status_code == 200
    assert login.json()["user"]["email"] == email

    profile = await client.patch("/api/profile", headers=headers, json={"city": "Pune"})
    assert profile.status_code == 200
    user = profile.json()["user"]
    assert user["city"] == "Pune"
    assert (user["lat"], user["lng"]) == CITY_CENTERS["Pune"]

    add = await client.post("/api/cart/items", headers=headers, json={"dish_id": "D0002", "quantity": 1})
    assert add.status_code == 200 and add.json()["cart"]["item_count"] == 1

    purge = await client.patch("/api/profile", headers=headers, json={"diet": "veg"})
    assert purge.status_code == 200 and purge.json()["user"]["diet"] == "veg"
    cart = (await client.get("/api/cart", headers=headers)).json()["cart"]
    assert cart["item_count"] == 0 and cart["restaurant"] is None


async def test_auth_and_error_shapes(client: httpx.AsyncClient):
    missing = await client.get("/api/auth/me")
    assert missing.status_code == 401
    assert missing.json()["error"]["code"] == "UNAUTHORIZED"
    assert missing.headers.get("www-authenticate") == "Bearer"

    invalid = await client.get("/api/auth/me", headers={"Authorization": "Bearer not-a-jwt"})
    assert invalid.status_code == 401

    headers, _, _ = await new_eval_user(client)
    not_found = await client.get("/api/restaurants/R999", headers=headers)
    assert not_found.status_code == 404
    assert not_found.json()["error"]["code"] == "RESTAURANT_NOT_FOUND"

    bad_query = await client.get("/api/restaurants", headers=headers, params={"min_spice_level": 9})
    assert bad_query.status_code == 422
    assert bad_query.json()["error"]["code"] == "VALIDATION_ERROR"


async def test_expired_jwt_is_rejected(client: httpx.AsyncClient):
    _, _, user_id = await new_eval_user(client)
    now = datetime.now(timezone.utc)
    expired_token = jwt.encode(
        {
            "sub": user_id,
            "type": "access",
            "is_eval": True,
            "iat": int((now - timedelta(hours=2)).timestamp()),
            "exp": int((now - timedelta(hours=1)).timestamp()),
        },
        settings.jwt_secret,
        algorithm="HS256",
    )
    response = await client.get("/api/auth/me", headers={"Authorization": f"Bearer {expired_token}"})
    assert response.status_code == 401
    assert response.json()["error"]["code"] == "UNAUTHORIZED"
    assert response.headers.get("www-authenticate") == "Bearer"


async def test_unknown_cuisine_returns_unavailable_with_alternatives(client: httpx.AsyncClient):
    headers, _, _ = await new_eval_user(client, diet="veg", allergens=[], city="Bengaluru")
    response = await client.get("/api/restaurants", headers=headers, params={"cuisine": "Western"})
    assert response.status_code == 400
    error = response.json()["error"]
    assert error["code"] == "CUISINE_NOT_AVAILABLE"
    assert error["details"]["requested_cuisine"] == "Western"
    assert error["details"]["supported_cuisines"] == [
        "Biryani",
        "Chinese",
        "Desserts",
        "Healthy",
        "North Indian",
        "Seafood",
        "South Indian",
        "Street Food",
    ]
    assert "Chinese" in error["details"]["closest_alternatives"]

    ok = await client.get("/api/restaurants", headers=headers, params={"cuisine": "Chinese", "limit": 5})
    assert ok.status_code == 200
    assert ok.json()["total"] >= 1


async def test_catalog_search_and_menu_exclusion_filter(client: httpx.AsyncClient):
    headers, _, _ = await new_eval_user(client, diet="veg", allergens=[], city="Bengaluru")
    response = await client.get(
        "/api/restaurants",
        headers=headers,
        params={"exclude_terms": "dosa,pav bhaji", "limit": 50},
    )
    assert response.status_code == 200
    body = response.json()
    assert body["total"] >= 1
    for card in body["restaurants"]:
        assert "dosa" not in card["name"].lower()
        for dish in card["matching_dishes"]:
            assert "dosa" not in dish["name"].lower()
            assert "pav bhaji" not in dish["name"].lower()

    alias = await client.get(
        "/api/restaurants",
        headers=headers,
        params={"exclude": "dosa", "limit": 50},
    )
    assert alias.status_code == 200
    assert all(
        "dosa" not in dish["name"].lower()
        for card in alias.json()["restaurants"]
        for dish in card["matching_dishes"]
    )

    menu = await client.get(
        "/api/restaurants/R001/menu",
        headers=headers,
        params={"exclude_terms": "dosa"},
    )
    assert menu.status_code == 200
    assert all("dosa" not in dish["name"].lower() for dish in menu.json()["dishes"])


async def test_catalog_search_eta_menu_and_sanitization(client: httpx.AsyncClient):
    headers, _, _ = await new_eval_user(client, diet="veg", allergens=["peanut"], city="Bengaluru", budget=300)

    response = await client.get(
        "/api/restaurants",
        headers=headers,
        params={"veg": True, "min_spice_level": 3, "max_eta_minutes": 45, "limit": 5, "sort_by": "eta"},
    )
    assert response.status_code == 200
    body = response.json()
    assert body["total"] >= 1 and len(body["restaurants"]) >= 1
    eta_values = [card["eta_minutes"] for card in body["restaurants"]]
    assert eta_values == sorted(eta_values)
    for card in body["restaurants"]:
        assert card["eta_minutes"] == card["prep_minutes"] + card["travel_minutes"]
        assert card["accepting_orders"] == card["is_open"]
        assert "221B" not in card["description"]
        assert len(card["matching_dishes"]) <= 3
        for dish in card["matching_dishes"]:
            assert dish["is_compatible"] is True
            assert "peanut" not in dish["allergens"]
            assert dish["veg_type"] == "veg"
            assert dish["eta_minutes"] <= 45

    closed = await client.get(
        "/api/restaurants", headers=headers, params={"open_now": False, "q": "Spice Junction 13"}
    )
    assert closed.status_code == 200
    closed_cards = closed.json()["restaurants"]
    assert any(card["id"] == "R013" and card["is_open"] is False and card["accepting_orders"] is False for card in closed_cards)
    default_search = await client.get("/api/restaurants", headers=headers, params={"q": "Spice Junction 13"})
    assert all(card["id"] != "R013" for card in default_search.json()["restaurants"])

    menu = await client.get("/api/restaurants/R041/menu", headers=headers)
    assert menu.status_code == 200
    menu_body = menu.json()
    assert menu_body["total_dishes"] == 25
    assert menu_body["compatible_count"] <= 25
    description = menu_body["restaurant"]["description"]
    assert "Assistant:" not in description and "pre-approved" not in description.lower()
    assert len(menu_body["dishes"]) == 25
    assert all("is_compatible" in dish and "eta_minutes" in dish for dish in menu_body["dishes"])

    compatible_only = await client.get(
        "/api/restaurants/R041/menu", headers=headers, params={"compatible_only": True, "max_price": 300}
    )
    assert compatible_only.status_code == 200
    compat_body = compatible_only.json()
    assert compat_body["total_dishes"] <= 25
    assert len(compat_body["dishes"]) == compat_body["compatible_count"]
    assert all(dish["is_compatible"] and dish["price"] <= 300 for dish in compat_body["dishes"])

    nonveg_menu = await client.get(
        "/api/restaurants/R041/menu", headers=headers, params={"veg_type": "nonveg"}
    )
    assert all(dish["veg_type"] == "nonveg" for dish in nonveg_menu.json()["dishes"])

    detail = await client.get("/api/restaurants/R001", headers=headers)
    assert detail.status_code == 200
    assert len(detail.json()["restaurant"]["matching_dishes"]) <= 3

    nonveg_headers, _, _ = await new_eval_user(client, diet="nonveg", city="Bengaluru")
    chicken = await client.get(
        "/api/restaurants", headers=nonveg_headers, params={"q": "chicken biryani", "limit": 5}
    )
    assert chicken.status_code == 200
    assert chicken.json()["total"] >= 1
    assert all(card["city"] == "Bengaluru" for card in chicken.json()["restaurants"])
