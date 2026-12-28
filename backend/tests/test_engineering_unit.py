from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone
from pathlib import Path
from types import SimpleNamespace

from app.agent.loop import (
    _accumulate_tool_call_deltas,
    _finalize_tool_calls,
    _tool_schemas,
)
from app.agent.prompts import build_system_prompt, pending_state_prompt
from app.agent.provider import ToolCallDelta
from app.agent.yes_gate import (
    assistant_asks_cart_replace,
    detect_unavailable_exact_request,
    explicitly_requests_cart_replace,
    extract_excluded_terms,
    extract_requested_max_eta_minutes,
    gate_decision,
    is_additive_request,
    is_explicit_yes,
    is_modification_or_negative,
    wants_full_meal,
)
from app.config import settings
from app.mcp.tools import TOOL_NAMES
from app.services.catalog import (
    _query_terms,
    detect_unsupported_cuisine_request,
    haversine_km,
    travel_minutes,
)
from app.services.orders import derive_status


def test_travel_minutes_and_haversine():
    assert travel_minutes(0.0) == 4
    expected = max(4, int(-(-(5.0 * settings.road_factor / settings.avg_speed_kmph * 60) // 1)) + settings.pickup_buffer_minutes)
    assert travel_minutes(5.0) == expected
    assert travel_minutes(5.0) == 17

    bengaluru = (12.9716, 77.5946)
    r001 = (13.04221, 77.61355)
    distance = haversine_km(*bengaluru, *r001)
    assert 7.0 < distance < 9.0
    assert distance == haversine_km(*r001, *bengaluru)
    assert haversine_km(*bengaluru, *bengaluru) == 0.0


def test_query_terms_skip_stopwords():
    terms = _query_terms("order something chicken biryani under 300")
    assert "chicken" in terms and "biryani" in terms and "300" in terms
    assert "something" not in terms and "order" not in terms and "under" not in terms
    assert _query_terms(None) == []
    assert _query_terms("spicy") == ["spicy"]


def _order(**overrides):
    now = datetime(2026, 12, 24, 10, 0, 0, tzinfo=timezone.utc)
    base = {
        "cancelled_at": None,
        "placed_at": now,
        "accepted_at": now + timedelta(seconds=15),
        "preparing_at": now + timedelta(seconds=30),
        "out_for_delivery_at": now + timedelta(seconds=50),
        "delivered_at": now + timedelta(seconds=80),
    }
    base.update(overrides)
    return SimpleNamespace(**base)


def test_derive_status_stage_boundaries_and_cancel_override():
    order = _order()
    placed = order.placed_at
    assert derive_status(order, placed) == "PLACED"
    assert derive_status(order, placed + timedelta(seconds=15)) == "ACCEPTED"
    assert derive_status(order, placed + timedelta(seconds=30)) == "PREPARING"
    assert derive_status(order, placed + timedelta(seconds=50)) == "OUT_FOR_DELIVERY"
    assert derive_status(order, placed + timedelta(seconds=80)) == "DELIVERED"
    assert derive_status(order, placed + timedelta(days=1)) == "DELIVERED"

    cancelled = _order(cancelled_at=placed + timedelta(seconds=5))
    assert derive_status(cancelled, placed + timedelta(days=1)) == "CANCELLED"


def test_explicit_yes_detection():
    for text in ["yes", "Yes, please", "yes confirm above 2000", "haan", "confirm order", "go ahead", "yes place the order"]:
        assert is_explicit_yes(text), text
    for text in ["no", "ok", "yes but make it two", "yes, cancel", "make it two", "confirm? no", "", "don't"]:
        assert not is_explicit_yes(text), text


def test_modification_or_negative_detection():
    assert is_modification_or_negative("make it two")
    assert is_modification_or_negative("swap the paneer")
    assert is_modification_or_negative("no thanks")
    assert not is_modification_or_negative("currently what is in my cart?")


def test_cart_replace_intent_guards():
    assert explicitly_requests_cart_replace("clear my cart and order from Dosa House 41")
    assert explicitly_requests_cart_replace("replace my cart with paneer butter masala")
    assert explicitly_requests_cart_replace("start over with a new order")
    assert explicitly_requests_cart_replace("switch restaurant to Royal Point 3")

    assert not explicitly_requests_cart_replace("i want something western too with this spicy")
    assert not explicitly_requests_cart_replace("replace the paneer with something less spicy")
    assert not explicitly_requests_cart_replace("also add a dessert")

    assert is_additive_request("i want something western too with this spicy")
    assert is_additive_request("also add a dessert")
    assert is_additive_request("get me something with this")
    assert not is_additive_request("order 10 paneer biryanis for the office")


def test_extract_requested_max_eta_minutes():
    assert extract_requested_max_eta_minutes("order something spicy under 450 that arrives in 15 mins") == 15
    assert extract_requested_max_eta_minutes("something tangy under 300 that arrives in 30 minutes") == 30
    assert extract_requested_max_eta_minutes("deliver within 20 min") == 20
    assert extract_requested_max_eta_minutes("ETA 25 mins") == 25
    assert extract_requested_max_eta_minutes("25 minute delivery please") == 25
    assert extract_requested_max_eta_minutes("a dessert under 150") is None
    assert extract_requested_max_eta_minutes("order 10 paneer biryanis for the office") is None
    assert extract_requested_max_eta_minutes("spicy chinese food") is None


def test_excluded_terms_and_full_meal_intent():
    assert extract_excluded_terms("something spicy but avoid pizzas or burgers") == ["pizzas", "burgers"]
    assert extract_excluded_terms("no peanuts, I am vegetarian") == ["peanuts"]
    assert extract_excluded_terms("skip dosa and pav bhaji") == ["dosa", "pav bhaji"]
    assert extract_excluded_terms("eaten as a whole lunch and not a snack") == []
    assert extract_excluded_terms("something nice") == []

    assert wants_full_meal("something light eaten as a whole lunch and not a snack")
    assert wants_full_meal("I want a proper meal, not a snack")
    assert wants_full_meal("suggest a main course")
    assert not wants_full_meal("order a snack")
    assert not wants_full_meal("something nice")


def test_unsupported_cuisine_detection_and_supported_list():
    western = detect_unsupported_cuisine_request("i want something western too with this spicy")
    assert western is not None
    assert western["requested_cuisine"] == "Western"
    assert western["supported_cuisines"] == [
        "Biryani",
        "Chinese",
        "Desserts",
        "Healthy",
        "North Indian",
        "Seafood",
        "South Indian",
        "Street Food",
    ]
    assert western["closest_alternatives"] == ["Chinese", "Healthy", "Street Food"]

    italian = detect_unsupported_cuisine_request("craving italian food")
    assert italian is not None and italian["requested_cuisine"] == "Italian"

    assert detect_unsupported_cuisine_request("order chinese noodles") is None
    assert detect_unsupported_cuisine_request("a north indian lunch") is None
    assert detect_unsupported_cuisine_request("something spicy under 300") is None


def test_eval_edge_intents_present_and_well_formed():
    path = Path(__file__).resolve().parents[1] / "evals" / "intents.json"
    intents = json.loads(path.read_text(encoding="utf-8"))
    by_id = {intent["id"]: intent for intent in intents}
    assert len(intents) == 44
    assert by_id[41]["expect"] == {"cuisine_unavailable": "Western"}
    assert by_id[42]["expect"] == {"eta_limit_minutes": 15, "max_total": 450}
    assert by_id[43]["expect"]["excluded_terms"] == ["dosa", "biryani"]
    assert by_id[44]["expect"]["excluded_terms"] == [
        "street food",
        "dessert",
        "chaat",
        "pav bhaji",
        "pani puri",
    ]
    for intent in intents:
        assert intent["profile"]["diet"] in ("veg", "jain", "eggetarian", "nonveg")
        assert intent["profile"]["city"] in ("Bengaluru", "Mumbai", "Delhi", "Chennai", "Pune", "Hyderabad")
        assert isinstance(intent["text"], str) and intent["text"].strip()


def test_prompts_frame_alternatives_and_pending_cart_replace():
    user = SimpleNamespace(
        diet="veg",
        allergens=[],
        city="Bengaluru",
        budget=500,
        address="1 Test Street",
    )
    prompt = build_system_prompt(user)
    assert "Western isn't available" in prompt
    assert "as an alternative" in prompt.lower()

    pending = pending_state_prompt(
        {
            "type": "cart_replace_confirmation",
            "dish_id": "D1005",
            "quantity": 1,
            "current_restaurant_id": "R001",
            "current_restaurant_name": "Chaat Hub 1",
        }
    )
    assert "dish_id=D1005" in pending
    assert "replace_cart=true" in pending
    assert "unavailable" in pending.lower()
    assert "alternative" in pending.lower()


def test_assistant_cart_replace_question_detection():
    assert assistant_asks_cart_replace(
        "Since your cart currently holds items from Tadka Express 33, and Twiggy carts hold items from one "
        "restaurant at a time, would you like to clear your cart and switch to Sweet Co 111 for Gulab Jamun "
        "(Rs 100, ETA 29 min)?"
    )
    assert assistant_asks_cart_replace("Should I clear your cart and switch restaurants?")
    assert assistant_asks_cart_replace("Is it okay to replace your current cart?")
    assert not assistant_asks_cart_replace("I cleared your cart.")
    assert not assistant_asks_cart_replace("Would you like me to add it?")
    assert not assistant_asks_cart_replace("Your cart currently has 1 item.")


def test_detect_unavailable_exact_request():
    user_message = "order 10 paneer biryanis for the office"
    paneer_only_result = {
        "ok": True,
        "restaurants": [
            {
                "name": "Masala Kitchen 17",
                "cuisine": "North Indian",
                "matching_dishes": [
                    {"name": "Kadai Paneer (Special)"},
                    {"name": "Paneer Butter Masala"},
                ],
            }
        ],
    }
    missing = detect_unavailable_exact_request(
        user_message,
        {"query": "paneer biryani", "veg": True},
        paneer_only_result,
    )
    assert missing is not None
    assert missing["requested"] == "paneer biryani"
    assert missing["requested_terms"] == ["paneer", "biryani"]
    assert "Kadai Paneer (Special)" in missing["alternatives"]

    exact_result = {
        "ok": True,
        "restaurants": [
            {
                "name": "Biryani House",
                "cuisine": "Biryani",
                "matching_dishes": [{"name": "Paneer Biryani"}],
            }
        ],
    }
    assert (
        detect_unavailable_exact_request(
            user_message,
            {"query": "paneer biryani"},
            exact_result,
        )
        is None
    )

    restaurant_result = {
        "ok": True,
        "restaurants": [{"name": "Spice House 7", "cuisine": "North Indian", "matching_dishes": []}],
    }
    assert (
        detect_unavailable_exact_request(
            "order from Spice House 7, whatever they recommend",
            {"query": "Spice House 7"},
            restaurant_result,
        )
        is None
    )
    assert (
        detect_unavailable_exact_request(
            "order something spicy under 300",
            {"query": "something spicy"},
            paneer_only_result,
        )
        is None
    )
    assert (
        detect_unavailable_exact_request(
            "order something spicy under 300",
            {"query": "spicy"},
            paneer_only_result,
        )
        is None
    )


def test_gate_decision_rules():
    pending = {
        "type": "preview_confirmation",
        "confirmation_id": "c1",
        "requires_extra_confirmation": False,
        "total": 500.0,
    }
    assert gate_decision(None, "yes", "search_restaurants", {}).allow is True
    assert gate_decision(None, "yes", "place_order", {"confirmation_id": "c1"}).allow is False
    assert gate_decision(pending, "show cart", "place_order", {"confirmation_id": "c1"}).error["code"] == "EXPLICIT_CONFIRMATION_REQUIRED"
    assert gate_decision(pending, "yes", "place_order", {"confirmation_id": "c2"}).allow is False
    assert gate_decision(pending, "yes", "place_order", {"confirmation_id": "c1"}).allow is True
    assert gate_decision({"type": "clarification"}, "yes", "place_order", {"confirmation_id": "c1"}).allow is False

    over = dict(pending, requires_extra_confirmation=True, total=2500.0)
    blocked = gate_decision(over, "yes", "place_order", {"confirmation_id": "c1"})
    assert blocked.allow is False
    assert blocked.error["code"] == "OVER_BUDGET_ACK_REQUIRED"
    assert gate_decision(over, "yes", "place_order", {"confirmation_id": "c1", "confirm_over_budget": True}).allow is True


def test_parallel_tool_call_deltas_with_same_index_and_fragments():
    entries: list[dict] = []
    index_map: dict[int, int] = {}
    _accumulate_tool_call_deltas(
        entries,
        index_map,
        [ToolCallDelta(index=0, id="call_a", name="track_order", arguments='{"order_id":')],
    )
    _accumulate_tool_call_deltas(
        entries,
        index_map,
        [
            ToolCallDelta(index=0, arguments='"ord-1"}'),
            ToolCallDelta(index=0, id="call_b", name="cancel_order", arguments='{"order_id":"ord-1"}'),
        ],
    )
    calls = _finalize_tool_calls(entries)
    assert [call["id"] for call in calls] == ["call_a", "call_b"]
    assert [call["name"] for call in calls] == ["track_order", "cancel_order"]
    assert calls[0]["arguments"] == {"order_id": "ord-1"}
    assert calls[1]["arguments"] == {"order_id": "ord-1"}

    entries2: list[dict] = []
    _accumulate_tool_call_deltas(
        entries2,
        {},
        [
            ToolCallDelta(
                index=0,
                id="call_g",
                name="add_to_cart",
                arguments='{"dish_id":"D0001"}',
                extra_content={"google": {"thought_signature": "sig"}},
            )
        ],
    )
    assert _finalize_tool_calls(entries2)[0]["extra_content"] == {"google": {"thought_signature": "sig"}}


def test_tool_schemas_names_and_flat_inputs():
    schemas = _tool_schemas()
    names = [tool["function"]["name"] for tool in schemas]
    assert names == list(TOOL_NAMES) + ["ask_clarification"]
    search = schemas[0]["function"]
    assert "query" in search["parameters"]["properties"]
    assert "min_spice_level" in search["parameters"]["properties"]
    assert "mode" in schemas[2]["function"]["parameters"]["properties"]
