from __future__ import annotations

import asyncio
import uuid
from datetime import datetime, timedelta, timezone

import httpx

from app.services.orders import order_event_stream
from tests.helpers import db_execute, new_eval_user, pick_dishes, read_sse


async def test_cart_flow_and_guardrails(client: httpx.AsyncClient):
    headers, _, _ = await new_eval_user(client, diet="veg", allergens=["peanut"], city="Bengaluru", budget=300)
    dishes = await pick_dishes()

    empty = await client.get("/api/cart", headers=headers)
    assert empty.status_code == 200
    assert empty.json()["cart"]["item_count"] == 0
    assert empty.json()["cart"]["restaurant"] is None
    assert empty.json()["cart"]["eta_minutes"] is None

    added = await client.post("/api/cart/items", headers=headers, json={"dish_id": "D0001", "quantity": 1})
    assert added.status_code == 200
    cart = added.json()["cart"]
    assert cart["item_count"] == 1 and cart["subtotal"] == 343.0
    assert cart["eta_minutes"] == cart["prep_minutes"] + cart["travel_minutes"]
    item_id = cart["items"][0]["item_id"]

    merged = await client.post(
        "/api/cart/items", headers=headers, json={"dish_id": "D0001", "quantity": 2, "mode": "add"}
    )
    assert merged.json()["cart"]["items"][0]["quantity"] == 3
    assert merged.json()["cart"]["item_count"] == 3

    patched = await client.patch(f"/api/cart/items/{item_id}", headers=headers, json={"quantity": 5})
    assert patched.json()["cart"]["items"][0]["quantity"] == 5

    removed = await client.post(
        "/api/cart/items", headers=headers, json={"dish_id": "D0001", "mode": "remove", "quantity": 99}
    )
    assert removed.status_code == 200
    assert removed.json()["cart"]["item_count"] == 0
    assert removed.json()["cart"]["restaurant"] is None

    await client.post("/api/cart/items", headers=headers, json={"dish_id": "D0001", "quantity": 1})

    diet = await client.post("/api/cart/items", headers=headers, json={"dish_id": "D0002"})
    assert diet.status_code == 409 and diet.json()["error"]["code"] == "DIET_VIOLATION"

    allergen = await client.post("/api/cart/items", headers=headers, json={"dish_id": dishes["peanut"].id})
    assert allergen.status_code == 409 and allergen.json()["error"]["code"] == "ALLERGEN_VIOLATION"

    closed = await client.post("/api/cart/items", headers=headers, json={"dish_id": dishes["closed"].id})
    assert closed.status_code == 409 and closed.json()["error"]["code"] == "RESTAURANT_CLOSED"

    conflict = await client.post("/api/cart/items", headers=headers, json={"dish_id": dishes["other_veg"].id})
    assert conflict.status_code == 409 and conflict.json()["error"]["code"] == "CART_RESTAURANT_CONFLICT"

    replaced = await client.post(
        "/api/cart/items",
        headers=headers,
        json={"dish_id": dishes["other_veg"].id, "quantity": 1, "replace_cart": True},
    )
    assert replaced.status_code == 200
    assert replaced.json()["cart"]["restaurant"]["id"] == dishes["other_veg"].restaurant_id
    assert replaced.json()["cart"]["items"][0]["dish_id"] == dishes["other_veg"].id

    cleared = await client.delete("/api/cart", headers=headers)
    assert cleared.status_code == 200 and cleared.json()["cart"]["item_count"] == 0

    preview_empty = await client.post("/api/cart/preview", headers=headers)
    assert preview_empty.status_code == 409 and preview_empty.json()["error"]["code"] == "CART_EMPTY"

    missing_dish = await client.post("/api/cart/items", headers=headers, json={"dish_id": "D9999"})
    assert missing_dish.status_code == 404 and missing_dish.json()["error"]["code"] == "DISH_NOT_FOUND"

    missing_item = await client.patch(f"/api/cart/items/{uuid.uuid4()}", headers=headers, json={"quantity": 2})
    assert missing_item.status_code == 404 and missing_item.json()["error"]["code"] == "CART_ITEM_NOT_FOUND"


async def test_preview_place_status_cancel_and_confirmation_guards(client: httpx.AsyncClient):
    headers, _, _ = await new_eval_user(client, diet="veg", allergens=["peanut"], city="Bengaluru")
    other_headers, _, _ = await new_eval_user(client, diet="nonveg", city="Mumbai")
    dishes = await pick_dishes()

    await client.post("/api/cart/items", headers=headers, json={"dish_id": "D0001", "quantity": 2})
    preview_response = await client.post("/api/cart/preview", headers=headers)
    assert preview_response.status_code == 200
    preview = preview_response.json()
    assert preview["total"] == 686.0
    assert preview["requires_extra_confirmation"] is False
    assert preview["expires_in_seconds"] == 600
    assert preview["item_count"] == 2
    assert preview["eta_minutes"] == preview["prep_minutes"] + preview["travel_minutes"]
    confirmation_id = preview["confirmation_id"]
    assert (await client.get("/api/cart", headers=headers)).json()["cart"]["item_count"] == 2

    placed = await client.post("/api/orders", headers=headers, json={"confirmation_id": confirmation_id})
    assert placed.status_code == 201
    order = placed.json()["order"]
    assert order["status"] == "PLACED"
    assert order["can_cancel"] is True
    assert order["next_status"] == "ACCEPTED"
    assert order["item_count"] == 2 and order["total"] == 686.0
    assert order["over_budget_acknowledged"] is False
    assert (await client.get("/api/cart", headers=headers)).json()["cart"]["item_count"] == 0
    order_id = order["id"]

    reused = await client.post("/api/orders", headers=headers, json={"confirmation_id": confirmation_id})
    assert reused.status_code == 409 and reused.json()["error"]["code"] == "CONFIRMATION_USED"
    fake = await client.post("/api/orders", headers=headers, json={"confirmation_id": str(uuid.uuid4())})
    assert fake.status_code == 404 and fake.json()["error"]["code"] == "CONFIRMATION_NOT_FOUND"
    invalid = await client.post("/api/orders", headers=headers, json={"confirmation_id": "not-a-uuid"})
    assert invalid.status_code == 404 and invalid.json()["error"]["code"] == "CONFIRMATION_NOT_FOUND"

    now = datetime.now(timezone.utc)
    await db_execute(
        "UPDATE orders SET accepted_at = :ts WHERE id = :id",
        {"ts": now - timedelta(seconds=1), "id": uuid.UUID(order_id)},
    )
    accepted = (await client.get(f"/api/orders/{order_id}", headers=headers)).json()["order"]
    assert accepted["status"] == "ACCEPTED" and accepted["can_cancel"] is True
    assert accepted["next_status"] == "PREPARING"

    await db_execute(
        "UPDATE orders SET preparing_at = :ts WHERE id = :id",
        {"ts": now - timedelta(seconds=1), "id": uuid.UUID(order_id)},
    )
    preparing = (await client.get(f"/api/orders/{order_id}", headers=headers)).json()["order"]
    assert preparing["status"] == "PREPARING" and preparing["can_cancel"] is False
    not_cancellable = await client.post(f"/api/orders/{order_id}/cancel", headers=headers)
    assert not_cancellable.status_code == 409
    assert not_cancellable.json()["error"]["code"] == "ORDER_NOT_CANCELLABLE"

    await db_execute(
        "UPDATE orders SET out_for_delivery_at = :ts WHERE id = :id",
        {"ts": now - timedelta(seconds=1), "id": uuid.UUID(order_id)},
    )
    assert (await client.get(f"/api/orders/{order_id}", headers=headers)).json()["order"]["status"] == "OUT_FOR_DELIVERY"
    await db_execute(
        "UPDATE orders SET delivered_at = :ts WHERE id = :id",
        {"ts": now - timedelta(seconds=1), "id": uuid.UUID(order_id)},
    )
    delivered = (await client.get(f"/api/orders/{order_id}", headers=headers)).json()["order"]
    assert delivered["status"] == "DELIVERED" and delivered["next_status"] is None

    # Second order: cancel while PLACED
    await client.post("/api/cart/items", headers=headers, json={"dish_id": "D0001", "quantity": 1})
    p2 = (await client.post("/api/cart/preview", headers=headers)).json()
    o2 = (await client.post("/api/orders", headers=headers, json={"confirmation_id": p2["confirmation_id"]})).json()["order"]
    cancelled = await client.post(f"/api/orders/{o2['id']}/cancel", headers=headers)
    assert cancelled.status_code == 200
    assert cancelled.json()["order"]["status"] == "CANCELLED"
    assert cancelled.json()["order"]["can_cancel"] is False
    again = await client.post(f"/api/orders/{o2['id']}/cancel", headers=headers)
    assert again.status_code == 409 and again.json()["error"]["code"] == "ORDER_NOT_CANCELLABLE"

    # Isolation
    assert (await client.get(f"/api/orders/{o2['id']}", headers=other_headers)).status_code == 404
    assert (await client.get(f"/api/orders/{o2['id']}/events", headers=other_headers)).status_code == 404
    await client.post("/api/cart/items", headers=headers, json={"dish_id": "D0001", "quantity": 1})
    own_preview = (await client.post("/api/cart/preview", headers=headers)).json()
    other_use = await client.post(
        "/api/orders", headers=other_headers, json={"confirmation_id": own_preview["confirmation_id"]}
    )
    assert other_use.status_code == 404 and other_use.json()["error"]["code"] == "CONFIRMATION_NOT_FOUND"

    # Stale confirmation
    await client.post("/api/cart/items", headers=headers, json={"dish_id": "D0001", "quantity": 1, "mode": "add"})
    stale = await client.post("/api/orders", headers=headers, json={"confirmation_id": own_preview["confirmation_id"]})
    assert stale.status_code == 409 and stale.json()["error"]["code"] == "CONFIRMATION_STALE"

    # Expired confirmation
    expired_preview = (await client.post("/api/cart/preview", headers=headers)).json()
    await db_execute(
        "UPDATE order_confirmations SET expires_at = :ts WHERE id = :id",
        {"ts": datetime.now(timezone.utc) - timedelta(seconds=1), "id": uuid.UUID(expired_preview["confirmation_id"])},
    )
    expired = await client.post("/api/orders", headers=headers, json={"confirmation_id": expired_preview["confirmation_id"]})
    assert expired.status_code == 409 and expired.json()["error"]["code"] == "CONFIRMATION_EXPIRED"

    # Over Rs 2,000 requires explicit acknowledgement
    await client.delete("/api/cart", headers=headers)
    added = await client.post(
        "/api/cart/items", headers=headers, json={"dish_id": dishes["over"].id, "quantity": 10}
    )
    assert added.status_code == 200
    over_preview = (await client.post("/api/cart/preview", headers=headers)).json()
    assert over_preview["total"] > 2000 and over_preview["requires_extra_confirmation"] is True
    no_ack = await client.post(
        "/api/orders", headers=headers, json={"confirmation_id": over_preview["confirmation_id"]}
    )
    assert no_ack.status_code == 409 and no_ack.json()["error"]["code"] == "OVER_BUDGET_ACK_REQUIRED"
    ack = await client.post(
        "/api/orders",
        headers=headers,
        json={"confirmation_id": over_preview["confirmation_id"], "confirm_over_budget": True},
    )
    assert ack.status_code == 201
    assert ack.json()["order"]["over_budget_acknowledged"] is True
    assert ack.json()["order"]["total"] > 2000

    orders = await client.get("/api/orders", headers=headers)
    assert orders.status_code == 200 and orders.json()["total"] >= 3
    cancelled_only = await client.get("/api/orders", headers=headers, params={"status": "CANCELLED"})
    assert cancelled_only.status_code == 200
    assert all(order["status"] == "CANCELLED" for order in cancelled_only.json()["orders"])
    assert cancelled_only.json()["total"] >= 1


async def test_closed_restaurant_blocks_preview_and_place(client: httpx.AsyncClient):
    headers, _, _ = await new_eval_user(client)
    try:
        added = await client.post("/api/cart/items", headers=headers, json={"dish_id": "D0001", "quantity": 1})
        assert added.status_code == 200

        await db_execute("UPDATE restaurants SET is_open = false WHERE id = 'R001'")
        preview_closed = await client.post("/api/cart/preview", headers=headers)
        assert preview_closed.status_code == 409
        assert preview_closed.json()["error"]["code"] == "RESTAURANT_CLOSED"

        await db_execute("UPDATE restaurants SET is_open = true WHERE id = 'R001'")
        preview = (await client.post("/api/cart/preview", headers=headers)).json()

        await db_execute("UPDATE restaurants SET is_open = false WHERE id = 'R001'")
        place_closed = await client.post(
            "/api/orders", headers=headers, json={"confirmation_id": preview["confirmation_id"]}
        )
        assert place_closed.status_code == 409
        assert place_closed.json()["error"]["code"] == "RESTAURANT_CLOSED"

        await db_execute("UPDATE restaurants SET is_open = true WHERE id = 'R001'")
        placed = await client.post(
            "/api/orders", headers=headers, json={"confirmation_id": preview["confirmation_id"]}
        )
        assert placed.status_code == 201
        assert placed.json()["order"]["status"] == "PLACED"
    finally:
        await db_execute("UPDATE restaurants SET is_open = true WHERE id = 'R001'")


async def test_order_event_stream_client_disconnect_is_clean(client: httpx.AsyncClient):
    headers, _, user_id = await new_eval_user(client)
    await client.post("/api/cart/items", headers=headers, json={"dish_id": "D0001", "quantity": 1})
    preview = (await client.post("/api/cart/preview", headers=headers)).json()
    order = (
        await client.post("/api/orders", headers=headers, json={"confirmation_id": preview["confirmation_id"]})
    ).json()["order"]

    stream = order_event_stream(uuid.UUID(user_id), order["id"])
    try:
        first_event = await asyncio.wait_for(anext(stream), timeout=10)
        assert "event: order_status" in first_event
        assert '"status":"PLACED"' in first_event
    finally:
        await stream.aclose()


async def test_order_sse_terminal_and_headers(client: httpx.AsyncClient):
    headers, _, _ = await new_eval_user(client)
    other_headers, _, _ = await new_eval_user(client, diet="nonveg", city="Mumbai")

    await client.post("/api/cart/items", headers=headers, json={"dish_id": "D0001", "quantity": 1})
    preview = (await client.post("/api/cart/preview", headers=headers)).json()
    order = (await client.post("/api/orders", headers=headers, json={"confirmation_id": preview["confirmation_id"]})).json()["order"]
    order_id = order["id"]
    await db_execute(
        "UPDATE orders SET delivered_at = :ts WHERE id = :id",
        {"ts": datetime.now(timezone.utc) - timedelta(seconds=1), "id": uuid.UUID(order_id)},
    )

    async with client.stream("GET", f"/api/orders/{order_id}/events", headers=headers) as response:
        assert response.status_code == 200
        assert "no-cache" in response.headers.get("cache-control", "")
        assert "no-transform" in response.headers.get("cache-control", "")
        assert response.headers.get("x-accel-buffering") == "no"
        assert response.headers.get("content-type", "").startswith("text/event-stream")
        events = await read_sse(response)

    assert [event["event"] for event in events] == ["order_status", "done"]
    status_payload = events[0]["data"]
    assert status_payload["is_terminal"] is True
    assert status_payload["order"]["status"] == "DELIVERED"
    assert status_payload["next_transition_at"] is None
    assert events[1]["data"] == {"order_id": order_id, "status": "DELIVERED"}

    forbidden = await client.get(f"/api/orders/{order_id}/events", headers=other_headers)
    assert forbidden.status_code == 404 and forbidden.json()["error"]["code"] == "ORDER_NOT_FOUND"
