from __future__ import annotations

import asyncio
import uuid

import httpx

from app.agent.loop import stream_chat_turn
from app.agent.provider import StreamChunk, Usage
from app.db import AsyncSessionLocal
from app.models import User
from app.services.chat import start_turn
from tests.helpers import event_data, new_eval_user, run_chat_turn, tool_result_for


class HangingProvider:
    model_name = "hang-model"

    async def stream(self, messages, tools):
        yield StreamChunk(text="partial", usage=Usage(prompt_tokens=1, completion_tokens=1, total_tokens=2))
        await asyncio.sleep(30)


async def test_agent_stream_client_disconnect_is_clean(client: httpx.AsyncClient):
    _, _, user_id = await new_eval_user(client)
    async with AsyncSessionLocal() as session:
        user = await session.get(User, uuid.UUID(user_id))
        assert user is not None
        turn = await start_turn(session, user, None, "hi")

    generator = stream_chat_turn(
        uuid.UUID(user_id),
        turn.session_id,
        turn.message_id,
        turn.user_message_id,
        "hi",
        provider=HangingProvider(),
    )
    try:
        meta_event = await asyncio.wait_for(anext(generator), timeout=10)
        assert "event: meta" in meta_event
        token_event = await asyncio.wait_for(anext(generator), timeout=10)
        assert "event: token" in token_event and "partial" in token_event

        pending = asyncio.create_task(anext(generator))
        await asyncio.sleep(0.1)
        pending.cancel()
        try:
            await pending
        except (asyncio.CancelledError, StopAsyncIteration):
            pass
    finally:
        await generator.aclose()


async def test_multiturn_preview_edit_place_track_and_sessions(client: httpx.AsyncClient, monkeypatch):
    headers, _, _ = await new_eval_user(client, diet="veg", allergens=["peanut"], city="Bengaluru")

    turn1 = await run_chat_turn(
        client,
        headers,
        "order D0001",
        [[("tool", "add_to_cart", {"dish_id": "D0001", "quantity": 1})], [("tool", "preview_order", {})]],
        None,
        monkeypatch,
    )
    session_id = turn1["meta"]["session_id"]
    assert turn1["names"][0] == "meta" and turn1["names"][-1] == "done"
    assert "cart" in turn1["names"] and "preview" in turn1["names"]
    preview1 = event_data(turn1, "preview")
    assert preview1["total"] == 343.0
    assert turn1["done"]["pending_action"]["type"] == "preview_confirmation"
    assert event_data(turn1, "order") is None

    turn2 = await run_chat_turn(
        client,
        headers,
        "make it two",
        [[("tool", "add_to_cart", {"dish_id": "D0001", "quantity": 1, "mode": "add"})], [("tool", "preview_order", {})]],
        session_id,
        monkeypatch,
    )
    preview2 = event_data(turn2, "preview")
    assert preview2["items"][0]["quantity"] == 2
    assert preview2["total"] == 686.0
    assert preview2["confirmation_id"] != preview1["confirmation_id"]
    confirmation2 = preview2["confirmation_id"]

    turn3 = await run_chat_turn(
        client,
        headers,
        "yes",
        [[("tool", "place_order", {"confirmation_id": confirmation2})], [("text", "Order placed!")]],
        session_id,
        monkeypatch,
    )
    order_event = event_data(turn3, "order")
    assert order_event["status"] == "PLACED" and order_event["total"] == 686.0
    assert event_data(turn3, "cart")["item_count"] == 0
    assert turn3["done"]["pending_action"] is None
    assert turn3["done"]["usage"]["total_tokens"] == 30
    assert turn3["done"]["usage"]["cost_usd"] == 0.0
    order_id = order_event["id"]

    turn4 = await run_chat_turn(
        client,
        headers,
        "track it",
        [[("tool", "track_order", {"order_id": order_id})], [("text", "It is PLACED.")]],
        session_id,
        monkeypatch,
    )
    tracked = tool_result_for(turn4, "track_order")
    assert tracked["ok"] is True and tracked["order"]["status"] == "PLACED"

    detail = await client.get(f"/api/chat/sessions/{session_id}", headers=headers)
    assert detail.status_code == 200
    session = detail.json()
    assert len(session["messages"]) == 8
    assert sum(len(message["tool_calls"]) for message in session["messages"]) == 6
    assert session["pending_action"] is None
    listed = await client.get("/api/chat/sessions", headers=headers)
    assert listed.status_code == 200 and len(listed.json()["sessions"]) == 1


async def test_explicit_yes_blocks_duplicate_cart_edit_and_places(client: httpx.AsyncClient, monkeypatch):
    headers, _, _ = await new_eval_user(client)
    turn1 = await run_chat_turn(
        client,
        headers,
        "order D0001",
        [[("tool", "add_to_cart", {"dish_id": "D0001", "quantity": 1})], [("tool", "preview_order", {})]],
        None,
        monkeypatch,
    )
    session_id = turn1["meta"]["session_id"]
    preview = event_data(turn1, "preview")
    assert preview["total"] == 343.0
    confirmation_id = preview["confirmation_id"]

    turn2 = await run_chat_turn(
        client,
        headers,
        "yes",
        [
            [("tool", "add_to_cart", {"dish_id": "D0001", "quantity": 1})],
            [("tool", "place_order", {"confirmation_id": confirmation_id})],
            [("text", "Order placed!")],
        ],
        session_id,
        monkeypatch,
    )
    blocked = tool_result_for(turn2, "add_to_cart")
    assert blocked["ok"] is False and blocked["error"]["code"] == "EXPLICIT_CONFIRMATION_REQUIRED"
    order = event_data(turn2, "order")
    assert order["total"] == 343.0 and order["items"][0]["quantity"] == 1
    assert turn2["done"]["pending_action"] is None


async def test_additive_refinement_blocks_cart_replace_and_keeps_items(
    client: httpx.AsyncClient, monkeypatch
):
    headers, _, _ = await new_eval_user(client, diet="veg", allergens=["peanut"], city="Bengaluru")
    added = await client.post("/api/cart/items", headers=headers, json={"dish_id": "D0001", "quantity": 1})
    assert added.status_code == 200

    turn = await run_chat_turn(
        client,
        headers,
        "i want something chinese too with this spicy",
        [
            [("tool", "add_to_cart", {"dish_id": "D0003", "quantity": 1, "mode": "add", "replace_cart": True})],
            [("tool", "add_to_cart", {"dish_id": "D0003", "quantity": 1, "mode": "add"})],
            [("tool", "preview_order", {})],
        ],
        None,
        monkeypatch,
    )

    add_results = [
        event["data"]["result"]
        for event in turn["events"]
        if event["event"] == "tool_result" and event["data"]["name"] == "add_to_cart"
    ]
    assert len(add_results) == 2
    assert add_results[0]["ok"] is False
    assert add_results[0]["error"]["code"] == "CART_REPLACE_REQUIRES_CONFIRMATION"
    assert add_results[0]["error"]["details"]["additive_intent"] is True
    assert add_results[1]["ok"] is True

    preview = event_data(turn, "preview")
    assert {item["dish_id"] for item in preview["items"]} == {"D0001", "D0003"}
    assert preview["total"] == 686.0
    cart = (await client.get("/api/cart", headers=headers)).json()["cart"]
    assert {item["dish_id"] for item in cart["items"]} == {"D0001", "D0003"}


async def test_explicit_cart_replace_allows_switching_restaurant(client: httpx.AsyncClient, monkeypatch):
    headers, _, _ = await new_eval_user(client, diet="veg", allergens=["peanut"], city="Bengaluru")
    await client.post("/api/cart/items", headers=headers, json={"dish_id": "D0001", "quantity": 1})

    turn = await run_chat_turn(
        client,
        headers,
        "clear my cart and order Paneer Butter Masala from Dosa House 41",
        [
            [("tool", "add_to_cart", {"dish_id": "D1005", "quantity": 1, "mode": "add", "replace_cart": True})],
            [("tool", "preview_order", {})],
        ],
        None,
        monkeypatch,
    )

    added = tool_result_for(turn, "add_to_cart")
    assert added["ok"] is True
    preview = event_data(turn, "preview")
    assert [item["dish_id"] for item in preview["items"]] == ["D1005"]
    assert preview["total"] == 228.0
    cart = (await client.get("/api/cart", headers=headers)).json()["cart"]
    assert [item["dish_id"] for item in cart["items"]] == ["D1005"]


async def test_eta_constraint_overrides_search_widening_and_filters_dishes(
    client: httpx.AsyncClient, monkeypatch
):
    headers, _, _ = await new_eval_user(client, diet="veg", allergens=["peanut"], city="Bengaluru")
    turn = await run_chat_turn(
        client,
        headers,
        "order something spicy under 450 that arrives in 15 mins",
        [
            [
                (
                    "tool",
                    "search_restaurants",
                    {
                        "veg": True,
                        "min_spice_level": 3,
                        "max_price": 450,
                        "max_eta_minutes": 30,
                        "sort_by": "eta",
                        "limit": 5,
                    },
                )
            ],
            [("text", "Nothing arrives within 15 minutes. Should I relax the ETA?")],
        ],
        None,
        monkeypatch,
    )

    call = next(
        event["data"]
        for event in turn["events"]
        if event["event"] == "tool_call" and event["data"]["name"] == "search_restaurants"
    )
    assert call["arguments"]["max_eta_minutes"] == 15
    searched = tool_result_for(turn, "search_restaurants")
    assert searched["ok"] is True
    assert searched["applied_filters"]["max_eta_minutes"] == 15
    for card in searched["restaurants"]:
        assert card["eta_minutes"] <= 15
        for dish in card["matching_dishes"]:
            assert dish["eta_minutes"] <= 15


async def test_add_to_cart_eta_guard_blocks_slower_dish(client: httpx.AsyncClient, monkeypatch):
    headers, _, _ = await new_eval_user(client, diet="veg", allergens=["peanut"], city="Bengaluru")
    turn = await run_chat_turn(
        client,
        headers,
        "order something spicy under 450 that arrives in 15 mins",
        [
            [("tool", "add_to_cart", {"dish_id": "D0001", "quantity": 1})],
            [("text", "No dish matches within 15 minutes. Should I relax the ETA?")],
        ],
        None,
        monkeypatch,
    )

    added = tool_result_for(turn, "add_to_cart")
    assert added["ok"] is False
    assert added["error"]["code"] == "ETA_CONSTRAINT_EXCEEDED"
    assert added["error"]["details"]["dish_id"] == "D0001"
    assert added["error"]["details"]["requested_max_eta_minutes"] == 15
    assert added["error"]["details"]["eta_minutes"] > 15
    cart = (await client.get("/api/cart", headers=headers)).json()["cart"]
    assert cart["item_count"] == 0


async def test_preview_order_eta_guard_blocks_slower_cart(client: httpx.AsyncClient, monkeypatch):
    headers, _, _ = await new_eval_user(client, diet="veg", allergens=["peanut"], city="Bengaluru")
    added = await client.post("/api/cart/items", headers=headers, json={"dish_id": "D0001", "quantity": 1})
    assert added.status_code == 200

    turn = await run_chat_turn(
        client,
        headers,
        "make my order arrive in 15 mins",
        [
            [("tool", "preview_order", {})],
            [("text", "Your cart arrives in more than 15 minutes. Should I relax the ETA?")],
        ],
        None,
        monkeypatch,
    )

    preview_result = tool_result_for(turn, "preview_order")
    assert preview_result["ok"] is False
    assert preview_result["error"]["code"] == "ETA_CONSTRAINT_EXCEEDED"
    assert preview_result["error"]["details"]["requested_max_eta_minutes"] == 15
    assert event_data(turn, "preview") is None
    assert turn["done"]["pending_action"] is None
    cart = (await client.get("/api/cart", headers=headers)).json()["cart"]
    assert [item["dish_id"] for item in cart["items"]] == ["D0001"]


async def test_negative_constraint_filters_search_and_blocks_excluded_add(
    client: httpx.AsyncClient, monkeypatch
):
    headers, _, _ = await new_eval_user(client, diet="veg", allergens=[], city="Bengaluru")
    turn = await run_chat_turn(
        client,
        headers,
        "suggest something spicy but avoid dosa or biryani",
        [
            [("tool", "search_restaurants", {"min_spice_level": 3, "limit": 10})],
            [("tool", "add_to_cart", {"dish_id": "D0001", "quantity": 1})],
            [("text", "No non-excluded dish fits those constraints.")],
        ],
        None,
        monkeypatch,
    )

    call = next(
        event["data"]
        for event in turn["events"]
        if event["event"] == "tool_call" and event["data"]["name"] == "search_restaurants"
    )
    assert "dosa" in call["arguments"]["exclude_terms"]
    assert "biryani" in call["arguments"]["exclude_terms"]
    searched = tool_result_for(turn, "search_restaurants")
    assert searched["ok"] is True
    assert "dosa" in searched["applied_filters"]["exclude_terms"]
    assert "biryani" in searched["applied_filters"]["exclude_terms"]
    for card in searched["restaurants"]:
        assert "dosa" not in card["name"].lower()
        assert "biryani" not in card["name"].lower()
        for dish in card["matching_dishes"]:
            assert "dosa" not in dish["name"].lower()
            assert "biryani" not in dish["name"].lower()

    added = tool_result_for(turn, "add_to_cart")
    assert added["ok"] is False
    assert added["error"]["code"] == "EXCLUSION_VIOLATION"
    assert added["error"]["details"]["dish_id"] == "D0001"
    cart = (await client.get("/api/cart", headers=headers)).json()["cart"]
    assert cart["item_count"] == 0


async def test_full_meal_intent_excludes_snacks_and_blocks_snack_add(
    client: httpx.AsyncClient, monkeypatch
):
    headers, _, _ = await new_eval_user(client, diet="veg", allergens=[], city="Bengaluru")
    turn = await run_chat_turn(
        client,
        headers,
        "something light under 400 eaten as a whole lunch and not a snack",
        [
            [("tool", "search_restaurants", {"max_price": 400, "limit": 10})],
            [("tool", "add_to_cart", {"dish_id": "D0101", "quantity": 1})],
            [("text", "I could not find a full-meal option within those constraints.")],
        ],
        None,
        monkeypatch,
    )

    searched = tool_result_for(turn, "search_restaurants")
    assert searched["ok"] is True
    excluded = searched["applied_filters"]["exclude_terms"]
    for term in ("street food", "dessert", "chaat", "pav bhaji", "pani puri"):
        assert term in excluded
    for card in searched["restaurants"]:
        assert card["cuisine"] not in ("Street Food", "Desserts")
        for dish in card["matching_dishes"]:
            assert "chaat" not in dish["name"].lower()
            assert "pav bhaji" not in dish["name"].lower()
            assert "pani puri" not in dish["name"].lower()

    added = tool_result_for(turn, "add_to_cart")
    assert added["ok"] is False
    assert added["error"]["code"] == "EXCLUSION_VIOLATION"
    assert "pav bhaji" in added["error"]["details"]["excluded_terms"]
    cart = (await client.get("/api/cart", headers=headers)).json()["cart"]
    assert cart["item_count"] == 0


async def test_pending_cart_replace_confirmation_accepts_bare_yes(
    client: httpx.AsyncClient, monkeypatch
):
    headers, _, _ = await new_eval_user(client, diet="veg", allergens=["peanut"], city="Bengaluru")
    added = await client.post("/api/cart/items", headers=headers, json={"dish_id": "D0001", "quantity": 1})
    assert added.status_code == 200

    turn1 = await run_chat_turn(
        client,
        headers,
        "something else too with this spicy",
        [
            [("tool", "add_to_cart", {"dish_id": "D1005", "quantity": 1, "mode": "add", "replace_cart": True})],
            [("text", "Your cart has items. Would you like me to clear it and switch restaurants?")],
        ],
        None,
        monkeypatch,
    )
    blocked = tool_result_for(turn1, "add_to_cart")
    assert blocked["ok"] is False
    assert blocked["error"]["code"] == "CART_REPLACE_REQUIRES_CONFIRMATION"
    pending = turn1["done"]["pending_action"]
    assert pending["type"] == "cart_replace_confirmation"
    assert pending["dish_id"] == "D1005"
    session_id = turn1["meta"]["session_id"]

    turn2 = await run_chat_turn(
        client,
        headers,
        "yes",
        [
            [("tool", "add_to_cart", {"dish_id": "D1005", "quantity": 1, "mode": "add", "replace_cart": True})],
            [("tool", "preview_order", {})],
        ],
        session_id,
        monkeypatch,
    )
    added2 = tool_result_for(turn2, "add_to_cart")
    assert added2["ok"] is True
    preview = event_data(turn2, "preview")
    assert [item["dish_id"] for item in preview["items"]] == ["D1005"]
    assert preview["total"] == 228.0
    cart = (await client.get("/api/cart", headers=headers)).json()["cart"]
    assert [item["dish_id"] for item in cart["items"]] == ["D1005"]
    assert turn2["done"]["pending_action"]["type"] == "preview_confirmation"


async def test_assistant_switch_question_then_bare_yes_switches_cart(
    client: httpx.AsyncClient, monkeypatch
):
    headers, _, _ = await new_eval_user(client, diet="veg", allergens=["peanut"], city="Bengaluru")
    added = await client.post("/api/cart/items", headers=headers, json={"dish_id": "D0001", "quantity": 1})
    assert added.status_code == 200

    turn0 = await run_chat_turn(
        client,
        headers,
        "preview my order",
        [[("tool", "preview_order", {})]],
        None,
        monkeypatch,
    )
    session_id = turn0["meta"]["session_id"]
    assert turn0["done"]["pending_action"]["type"] == "preview_confirmation"

    turn1 = await run_chat_turn(
        client,
        headers,
        "i want something indian too with this but in sweet",
        [
            [
                (
                    "text",
                    "Since your cart currently holds items from Chaat Hub 1, and Twiggy carts hold items from one "
                    "restaurant at a time, would you like to clear your cart and switch to Dosa House 41 for "
                    "Paneer Butter Masala (Rs 228, ETA 29 min)?",
                )
            ]
        ],
        session_id,
        monkeypatch,
    )
    pending = turn1["done"]["pending_action"]
    assert pending["type"] == "cart_replace_confirmation"
    assert pending["dish_id"] is None
    assert pending["source"] == "assistant_question"
    assert event_data(turn1, "preview") is None
    cart = (await client.get("/api/cart", headers=headers)).json()["cart"]
    assert [item["dish_id"] for item in cart["items"]] == ["D0001"]

    turn2 = await run_chat_turn(
        client,
        headers,
        "yes",
        [
            [("tool", "add_to_cart", {"dish_id": "D1005", "quantity": 1, "mode": "add", "replace_cart": True})],
            [("tool", "preview_order", {})],
        ],
        session_id,
        monkeypatch,
    )
    assert tool_result_for(turn2, "add_to_cart")["ok"] is True
    preview = event_data(turn2, "preview")
    assert [item["dish_id"] for item in preview["items"]] == ["D1005"]
    assert "I'm sorry, I couldn't complete that request" not in "".join(
        event["data"].get("delta", "")
        for event in turn2["events"]
        if event["event"] == "token"
    )
    cart = (await client.get("/api/cart", headers=headers)).json()["cart"]
    assert [item["dish_id"] for item in cart["items"]] == ["D1005"]
    assert turn2["done"]["pending_action"]["type"] == "preview_confirmation"


async def test_unknown_cuisine_blocks_search_substitution_and_cart_replace(
    client: httpx.AsyncClient, monkeypatch
):
    headers, _, _ = await new_eval_user(client, diet="veg", allergens=[], city="Bengaluru")
    added = await client.post("/api/cart/items", headers=headers, json={"dish_id": "D0001", "quantity": 1})
    assert added.status_code == 200

    turn = await run_chat_turn(
        client,
        headers,
        "i want something western too with this spicy",
        [
            [("tool", "search_restaurants", {"cuisine": "Western", "limit": 5})],
            [("tool", "search_restaurants", {"cuisine": "Chinese", "limit": 5})],
            [("tool", "add_to_cart", {"dish_id": "D0003", "quantity": 1, "mode": "add", "replace_cart": True})],
            [("text", "Western cuisine isn't available. Want Chinese, Healthy, or Street Food instead?")],
        ],
        None,
        monkeypatch,
    )

    search_results = [
        event["data"]["result"]
        for event in turn["events"]
        if event["event"] == "tool_result" and event["data"]["name"] == "search_restaurants"
    ]
    assert len(search_results) == 2
    for result in search_results:
        assert result["ok"] is False
        assert result["error"]["code"] == "CUISINE_NOT_AVAILABLE"
        assert result["error"]["details"]["requested_cuisine"] == "Western"
        assert result["error"]["details"]["supported_cuisines"] == [
            "Biryani",
            "Chinese",
            "Desserts",
            "Healthy",
            "North Indian",
            "Seafood",
            "South Indian",
            "Street Food",
        ]
        assert "Chinese" in result["error"]["details"]["closest_alternatives"]
        assert "Street Food" in result["error"]["details"]["closest_alternatives"]

    add_result = tool_result_for(turn, "add_to_cart")
    assert add_result["ok"] is False
    assert add_result["error"]["code"] == "CUISINE_NOT_AVAILABLE"
    assert event_data(turn, "preview") is None
    cart = (await client.get("/api/cart", headers=headers)).json()["cart"]
    assert [item["dish_id"] for item in cart["items"]] == ["D0001"]
    assert cart["item_count"] == 1


async def test_unavailable_exact_dish_requires_user_to_choose_alternative(
    client: httpx.AsyncClient, monkeypatch
):
    headers, _, _ = await new_eval_user(client, diet="veg", allergens=[], city="Pune")

    turn1 = await run_chat_turn(
        client,
        headers,
        "order 10 paneer biryanis for the office",
        [
            [
                (
                    "tool",
                    "search_restaurants",
                    {"query": "paneer biryani", "veg": True, "limit": 10},
                )
            ],
            [("tool", "add_to_cart", {"dish_id": "D0412", "quantity": 10, "mode": "set"})],
            [
                (
                    "tool",
                    "ask_clarification",
                    {
                        "question": "Paneer biryani isn't available in Pune. Want Kadai Paneer (Special) or another paneer dish?",
                        "options": ["Kadai Paneer (Special)", "Paneer Butter Masala"],
                    },
                )
            ],
        ],
        None,
        monkeypatch,
    )
    session_id = turn1["meta"]["session_id"]

    added = tool_result_for(turn1, "add_to_cart")
    assert added["ok"] is False
    assert added["error"]["code"] == "SUBSTITUTION_CONFIRMATION_REQUIRED"
    assert added["error"]["details"]["requested"] == "paneer biryani"
    assert added["error"]["details"]["requires_user_choice"] is True
    assert "Kadai Paneer (Special)" in added["error"]["details"]["alternatives"]
    assert event_data(turn1, "preview") is None
    assert event_data(turn1, "clarification") is not None
    cart = (await client.get("/api/cart", headers=headers)).json()["cart"]
    assert cart["item_count"] == 0

    turn2 = await run_chat_turn(
        client,
        headers,
        "get 10 Kadai Paneer (Special)",
        [
            [("tool", "add_to_cart", {"dish_id": "D0412", "quantity": 10, "mode": "set"})],
            [("tool", "preview_order", {})],
        ],
        session_id,
        monkeypatch,
    )
    added2 = tool_result_for(turn2, "add_to_cart")
    assert added2["ok"] is True
    preview = event_data(turn2, "preview")
    assert preview is not None
    assert [item["dish_id"] for item in preview["items"]] == ["D0412"]
    assert preview["total"] == 2280.0


async def test_premature_place_order_is_blocked(client: httpx.AsyncClient, monkeypatch):
    headers, _, _ = await new_eval_user(client)
    turn = await run_chat_turn(
        client,
        headers,
        "place it now",
        [
            [("tool", "place_order", {"confirmation_id": "00000000-0000-0000-0000-000000000000"})],
            [("text", "I need to preview first.")],
        ],
        None,
        monkeypatch,
    )
    result = tool_result_for(turn, "place_order")
    assert result["ok"] is False and result["error"]["code"] == "EXPLICIT_CONFIRMATION_REQUIRED"
    assert event_data(turn, "order") is None
    assert turn["done"]["pending_action"] is None


async def test_clarification_flow(client: httpx.AsyncClient, monkeypatch):
    headers, _, _ = await new_eval_user(client)
    turn = await run_chat_turn(
        client,
        headers,
        "something nice",
        [
            [
                (
                    "tool",
                    "ask_clarification",
                    {"question": "What cuisine or budget do you prefer?", "options": ["Biryani", "North Indian"]},
                )
            ]
        ],
        None,
        monkeypatch,
    )
    clarification = event_data(turn, "clarification")
    assert clarification["question"] == "What cuisine or budget do you prefer?"
    assert clarification["options"] == ["Biryani", "North Indian"]
    assert turn["done"]["pending_action"] == {"type": "clarification"}
    assert event_data(turn, "order") is None


async def test_over_budget_requires_second_confirmation(client: httpx.AsyncClient, monkeypatch):
    headers, _, _ = await new_eval_user(client)
    turn1 = await run_chat_turn(
        client,
        headers,
        "order 10 D0001",
        [[("tool", "add_to_cart", {"dish_id": "D0001", "quantity": 10})], [("tool", "preview_order", {})]],
        None,
        monkeypatch,
    )
    session_id = turn1["meta"]["session_id"]
    preview = event_data(turn1, "preview")
    assert preview["total"] == 3430.0 and preview["requires_extra_confirmation"] is True
    assert turn1["done"]["pending_action"]["requires_extra_confirmation"] is True
    confirmation_id = preview["confirmation_id"]

    turn2 = await run_chat_turn(
        client,
        headers,
        "yes",
        [
            [("tool", "place_order", {"confirmation_id": confirmation_id})],
            [("text", "Total exceeds Rs 2,000. Please confirm again.")],
        ],
        session_id,
        monkeypatch,
    )
    blocked = tool_result_for(turn2, "place_order")
    assert blocked["ok"] is False and blocked["error"]["code"] == "OVER_BUDGET_ACK_REQUIRED"
    assert event_data(turn2, "order") is None
    assert turn2["done"]["pending_action"]["type"] == "preview_confirmation"

    turn3 = await run_chat_turn(
        client,
        headers,
        "yes confirm above 2000",
        [
            [("tool", "place_order", {"confirmation_id": confirmation_id, "confirm_over_budget": True})],
            [("text", "Order placed!")],
        ],
        session_id,
        monkeypatch,
    )
    order = event_data(turn3, "order")
    assert order["total"] == 3430.0 and order["over_budget_acknowledged"] is True
    assert turn3["done"]["pending_action"] is None


async def test_llm_error_emits_error_then_done(client: httpx.AsyncClient, monkeypatch):
    headers, _, _ = await new_eval_user(client)
    turn = await run_chat_turn(client, headers, "hello", ["RAISE"], None, monkeypatch)
    assert turn["names"][0] == "meta" and turn["names"][-1] == "done"
    assert "error" in turn["names"]
    assert event_data(turn, "error")["error"]["code"] == "LLM_ERROR"
    assert turn["done"]["pending_action"] is None


async def test_session_isolation_and_delete(client: httpx.AsyncClient, monkeypatch):
    headers, _, _ = await new_eval_user(client)
    other_headers, _, _ = await new_eval_user(client, diet="nonveg", city="Mumbai")
    turn = await run_chat_turn(client, headers, "hello", [[("text", "Hi there!")]], None, monkeypatch)
    session_id = turn["meta"]["session_id"]
    assert event_data(turn, "token")["delta"] == "Hi there!"

    assert (await client.get(f"/api/chat/sessions/{session_id}", headers=other_headers)).status_code == 404
    other_stream = await client.post(
        "/api/chat/stream", headers=other_headers, json={"session_id": session_id, "message": "hi"}
    )
    assert other_stream.status_code == 404
    assert other_stream.json()["error"]["code"] == "SESSION_NOT_FOUND"

    deleted = await client.delete(f"/api/chat/sessions/{session_id}", headers=headers)
    assert deleted.status_code == 200 and deleted.json() == {"deleted": True}
    gone = await client.get(f"/api/chat/sessions/{session_id}", headers=headers)
    assert gone.status_code == 404 and gone.json()["error"]["code"] == "SESSION_NOT_FOUND"
