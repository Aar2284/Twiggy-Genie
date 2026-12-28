"""Streaming tool-calling agent loop with confirmation gate state machine."""

from __future__ import annotations

import asyncio
import json
import logging
import time
import uuid
from collections.abc import AsyncIterator
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.agent.prompts import build_system_prompt, pending_state_prompt
from app.agent.provider import ChatProvider, get_provider
from app.agent.yes_gate import (
    FULL_MEAL_EXCLUSION_TERMS,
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
from app.db import AsyncSessionLocal
from app.mcp.tools import TOOL_DESCRIPTIONS, execute_tool
from app.models import ChatSession, Dish, Restaurant, User
from app.schemas.chat import ChatMessageOut  # noqa: F401  (kept for schema import parity)
from app.schemas.common import ApiError
from app.schemas.mcp_io import (
    AddToCartInput,
    CancelOrderInput,
    GetMenuInput,
    PlaceOrderInput,
    PreviewOrderInput,
    SearchRestaurantsInput,
    TrackOrderInput,
    ViewCartInput,
)
from app.services import cart as cart_service
from app.services import catalog as catalog_service
from app.services.chat import finalize_turn, get_llm_history
from app.services.guardrails import check_dish
from app.services.sse import sse_event

logger = logging.getLogger(__name__)

MAX_ITERATIONS = 8
MAX_DISCOVERY_CALLS = 4
FALLBACK_TEXT = "I'm sorry, I couldn't complete that request. Please try again."

_TOOL_SCHEMAS: list[dict[str, Any]] | None = None


def _tool_schemas() -> list[dict[str, Any]]:
    global _TOOL_SCHEMAS
    if _TOOL_SCHEMAS is None:
        schema_inputs = [
            ("search_restaurants", SearchRestaurantsInput),
            ("get_menu", GetMenuInput),
            ("add_to_cart", AddToCartInput),
            ("view_cart", ViewCartInput),
            ("preview_order", PreviewOrderInput),
            ("place_order", PlaceOrderInput),
            ("track_order", TrackOrderInput),
            ("cancel_order", CancelOrderInput),
        ]
        schemas: list[dict[str, Any]] = []
        for name, model in schema_inputs:
            parameters = model.model_json_schema()
            parameters.pop("title", None)
            schemas.append(
                {
                    "type": "function",
                    "function": {
                        "name": name,
                        "description": TOOL_DESCRIPTIONS[name],
                        "parameters": parameters,
                    },
                }
            )
        schemas.append(
            {
                "type": "function",
                "function": {
                    "name": "ask_clarification",
                    "description": (
                        "Ask exactly one concise clarifying question when the user's request is ambiguous "
                        "(for example 'something nice', or 'make it two' with no prior item). Ends the turn; "
                        "never ask more than one question in a turn."
                    ),
                    "parameters": {
                        "type": "object",
                        "properties": {
                            "question": {"type": "string"},
                            "options": {"type": "array", "items": {"type": "string"}},
                        },
                        "required": ["question"],
                    },
                },
            }
        )
        _TOOL_SCHEMAS = schemas
    return _TOOL_SCHEMAS


async def _execute_agent_tool(user_id: uuid.UUID, name: str, arguments: dict[str, Any]) -> dict[str, Any]:
    async with AsyncSessionLocal() as session:
        user = await session.get(User, user_id)
        if user is None:
            return {
                "ok": False,
                "error": {"code": "UNAUTHORIZED", "message": "User not found", "details": {}},
            }
        return await execute_tool(session, user, name, arguments)


async def _fetch_cart_out(user_id: uuid.UUID) -> dict[str, Any] | None:
    async with AsyncSessionLocal() as session:
        user = await session.get(User, user_id)
        if user is None:
            return None
        cart = await cart_service.get_cart(session, user)
        return cart.model_dump(mode="json")


async def _current_cart_summary(user_id: uuid.UUID) -> dict[str, Any]:
    async with AsyncSessionLocal() as session:
        user = await session.get(User, user_id)
        if user is None:
            return {"item_count": 0, "restaurant_id": None, "restaurant_name": None}
        cart = await cart_service.get_cart(session, user)
        return {
            "item_count": cart.item_count,
            "restaurant_id": cart.restaurant.id if cart.restaurant else None,
            "restaurant_name": cart.restaurant.name if cart.restaurant else None,
        }


async def _dish_eta_for_user(user_id: uuid.UUID, dish_id: str) -> dict[str, Any] | None:
    """Resolve a dish's arrival ETA (prep + travel). Returns None if it cannot be added anyway."""
    async with AsyncSessionLocal() as session:
        user = await session.get(User, user_id)
        dish = await session.get(Dish, dish_id) if dish_id else None
        if user is None or dish is None:
            return None
        restaurant = await session.get(Restaurant, dish.restaurant_id)
        if restaurant is None or not restaurant.is_open:
            return None
        if not check_dish(dish, user)[0]:
            return None
        distance = catalog_service.haversine_km(
            float(user.lat), float(user.lng), float(restaurant.lat), float(restaurant.lng)
        )
        travel = catalog_service.travel_minutes(distance)
        return {
            "dish_id": dish.id,
            "dish_name": dish.name,
            "restaurant_id": restaurant.id,
            "restaurant_name": restaurant.name,
            "restaurant_cuisine": restaurant.cuisine,
            "eta_minutes": dish.prep_minutes + travel,
        }


async def _current_cart_eta_summary(user_id: uuid.UUID) -> dict[str, Any]:
    async with AsyncSessionLocal() as session:
        user = await session.get(User, user_id)
        if user is None:
            return {"item_count": 0, "eta_minutes": None, "restaurant_id": None, "restaurant_name": None}
        cart = await cart_service.get_cart(session, user)
        return {
            "item_count": cart.item_count,
            "eta_minutes": cart.eta_minutes if cart.item_count else None,
            "restaurant_id": cart.restaurant.id if cart.restaurant else None,
            "restaurant_name": cart.restaurant.name if cart.restaurant else None,
        }


def _accumulate_tool_call_deltas(
    entries: list[dict[str, str]],
    index_to_pos: dict[int, int],
    deltas: list[Any],
) -> None:
    for delta in deltas:
        position: int | None = None
        if delta.id:
            for position_candidate, entry in enumerate(entries):
                if entry["id"] == delta.id:
                    position = position_candidate
                    break
            if position is None:
                entries.append({"id": delta.id, "name": "", "arguments": "", "extra_content": None})
                position = len(entries) - 1
            index_to_pos[delta.index] = position
        else:
            position = index_to_pos.get(delta.index)
            if position is None:
                entries.append({"id": "", "name": "", "arguments": "", "extra_content": None})
                position = len(entries) - 1
                index_to_pos[delta.index] = position
        entry = entries[position]
        if delta.name:
            entry["name"] += delta.name
        if delta.arguments:
            entry["arguments"] += delta.arguments
        if delta.extra_content:
            entry["extra_content"] = delta.extra_content


def _finalize_tool_calls(entries: list[dict[str, Any]]) -> list[dict[str, Any]]:
    result: list[dict[str, Any]] = []
    for entry in entries:
        name = entry["name"].strip()
        if not name:
            continue
        call_id = entry["id"] or f"call_{uuid.uuid4().hex[:12]}"
        raw_arguments = entry["arguments"].strip() or "{}"
        parse_error: str | None = None
        arguments: dict[str, Any] = {}
        try:
            parsed = json.loads(raw_arguments)
            if not isinstance(parsed, dict):
                raise ValueError("arguments must be a JSON object")
            arguments = parsed
        except Exception:
            parse_error = "invalid JSON arguments"
        result.append(
            {
                "id": call_id,
                "name": name,
                "arguments": arguments,
                "raw_arguments": raw_arguments,
                "parse_error": parse_error,
                "extra_content": entry.get("extra_content"),
            }
        )
    return result


def _trace_entry(
    call_id: str,
    name: str,
    arguments: dict[str, Any],
    ok: bool,
    duration_ms: int,
    result_summary: str,
) -> dict[str, Any]:
    return {
        "call_id": call_id,
        "name": name,
        "arguments": arguments if isinstance(arguments, dict) else {},
        "ok": ok,
        "duration_ms": duration_ms,
        "result_summary": result_summary,
    }


def _preview_summary_text(result: dict[str, Any]) -> str:
    restaurant = result.get("restaurant") or {}
    items = result.get("items") or []
    item_text = ", ".join(
        f"{item.get('quantity')} x {item.get('name')}" for item in items if isinstance(item, dict)
    )
    lines = [
        f"Preview from {restaurant.get('name', 'the restaurant')}: {item_text}.",
        f"Total: Rs {result.get('total')} (ETA {result.get('eta_minutes')} min).",
    ]
    if result.get("requires_extra_confirmation"):
        lines.append(
            "This total is above Rs 2,000. Please confirm again explicitly (reply \"yes, confirm above 2000\")."
        )
    else:
        lines.append('Reply "yes" to place the order, or tell me what to change.')
    return " ".join(lines)


def _summarize(name: str, result: dict[str, Any]) -> str:
    if not result.get("ok"):
        error = result.get("error") or {}
        return f"error {error.get('code', 'UNKNOWN')}: {str(error.get('message', ''))[:140]}"
    if name == "search_restaurants":
        return f"{len(result.get('restaurants', []))} restaurants found"
    if name == "get_menu":
        return f"{result.get('total_dishes', 0)} dishes ({result.get('compatible_count', 0)} compatible)"
    if name in ("add_to_cart", "view_cart"):
        cart = result.get("cart") or {}
        return f"cart: {cart.get('item_count', 0)} items, total Rs {cart.get('total', 0)}"
    if name == "preview_order":
        return (
            f"preview total Rs {result.get('total')}, "
            f"requires_extra_confirmation={result.get('requires_extra_confirmation')}"
        )
    if name in ("place_order", "track_order", "cancel_order"):
        order = result.get("order") or {}
        return f"order {order.get('id')} status {order.get('status')} total Rs {order.get('total')}"
    if name == "ask_clarification":
        return "clarification asked"
    return "ok"


async def stream_chat_turn(
    user_id: uuid.UUID | str,
    session_id: uuid.UUID | str,
    assistant_message_id: uuid.UUID | str,
    user_message_id: uuid.UUID | str,
    user_message: str,
    provider: ChatProvider | None = None,
) -> AsyncIterator[str]:
    """Run one chat turn and emit contract SSE events (meta, token, tool_call, tool_result, ...)."""
    started = time.monotonic()
    user_uuid = uuid.UUID(str(user_id))
    requested_eta = extract_requested_max_eta_minutes(user_message)
    raw_exclusions = extract_excluded_terms(user_message)
    if wants_full_meal(user_message):
        raw_exclusions = [*raw_exclusions, *FULL_MEAL_EXCLUSION_TERMS]
    message_exclusions = catalog_service.normalize_exclusion_terms(raw_exclusions)
    unsupported_cuisine = catalog_service.detect_unsupported_cuisine_request(user_message)
    session_uuid = uuid.UUID(str(session_id))
    assistant_uuid = uuid.UUID(str(assistant_message_id))
    _ = uuid.UUID(str(user_message_id))

    model_name = getattr(provider, "model_name", settings.llm_model) if provider is not None else settings.llm_model
    pending_action: dict[str, Any] | None = None

    try:
        async with AsyncSessionLocal() as session:
            user = await session.get(User, user_uuid)
            chat_session = await session.get(ChatSession, session_uuid)
            if user is None or chat_session is None or chat_session.user_id != user_uuid:
                yield sse_event(
                    "error",
                    {"error": {"code": "SESSION_NOT_FOUND", "message": "Chat session not found", "details": {}}},
                )
                yield sse_event(
                    "done",
                    {
                        "session_id": str(session_uuid),
                        "message_id": str(assistant_uuid),
                        "pending_action": None,
                        "usage": {"prompt_tokens": 0, "completion_tokens": 0, "total_tokens": 0, "cost_usd": 0.0},
                    },
                )
                return
            pending_action = chat_session.pending_action
            if (
                pending_action
                and pending_action.get("type") == "cart_replace_confirmation"
                and not is_explicit_yes(user_message)
            ):
                pending_action = None
                chat_session.pending_action = None
                await session.commit()
            if (
                pending_action
                and pending_action.get("type") == "preview_confirmation"
                and not is_explicit_yes(user_message)
                and (is_modification_or_negative(user_message) or is_additive_request(user_message))
            ):
                pending_action = None
                chat_session.pending_action = None
                await session.commit()
            history = await get_llm_history(session, session_uuid, assistant_uuid)
            system_prompt = build_system_prompt(user) + pending_state_prompt(pending_action)
    except asyncio.CancelledError:
        return

    pending_for_gate = pending_action
    unavailable_exact_request: dict[str, Any] | None = None
    yield sse_event("meta", {"session_id": str(session_uuid), "message_id": str(assistant_uuid), "model": model_name})

    messages: list[dict[str, Any]] = [{"role": "system", "content": system_prompt}, *history]
    trace: list[dict[str, Any]] = []
    assistant_text = ""
    prompt_tokens = 0
    completion_tokens = 0
    ended_with: str | None = None
    clarification_question: str | None = None
    order_placed = False

    try:
        if provider is None:
            provider = get_provider()
        model_name = getattr(provider, "model_name", settings.llm_model)
        tools = _tool_schemas()
        discovery_calls = 0

        for _ in range(MAX_ITERATIONS):
            text_parts: list[str] = []
            tool_entries: list[dict[str, str]] = []
            index_to_pos: dict[int, int] = {}

            try:
                async for chunk in provider.stream(messages, tools):
                    if chunk.text:
                        text_parts.append(chunk.text)
                        assistant_text += chunk.text
                        yield sse_event("token", {"delta": chunk.text})
                    if chunk.tool_call_deltas:
                        _accumulate_tool_call_deltas(tool_entries, index_to_pos, chunk.tool_call_deltas)
                    if chunk.usage is not None:
                        prompt_tokens += chunk.usage.prompt_tokens
                        completion_tokens += chunk.usage.completion_tokens
            except Exception:
                logger.exception("LLM provider stream failed")
                yield sse_event(
                    "error",
                    {
                        "error": {
                            "code": "LLM_ERROR",
                            "message": "The assistant could not be reached. Please try again.",
                            "details": {},
                        }
                    },
                )
                break

            llm_text = "".join(text_parts)
            tool_calls = _finalize_tool_calls(tool_entries)
            if not tool_calls:
                break

            assistant_tool_calls: list[dict[str, Any]] = []
            for call in tool_calls:
                tool_call_message: dict[str, Any] = {
                    "id": call["id"],
                    "type": "function",
                    "function": {"name": call["name"], "arguments": call["raw_arguments"]},
                }
                if call.get("extra_content"):
                    tool_call_message["extra_content"] = call["extra_content"]
                assistant_tool_calls.append(tool_call_message)
            messages.append(
                {
                    "role": "assistant",
                    "content": llm_text or None,
                    "tool_calls": assistant_tool_calls,
                }
            )

            stop_turn = False
            for call in tool_calls:
                call_id = call["id"]
                name = call["name"]
                args = call["arguments"]
                if name in ("search_restaurants", "get_menu") and not call["parse_error"]:
                    if name == "search_restaurants" and requested_eta is not None:
                        args = {**args, "max_eta_minutes": requested_eta}
                    if message_exclusions:
                        raw_model_exclusions = args.get("exclude_terms") or args.get("exclude") or []
                        if isinstance(raw_model_exclusions, str):
                            raw_model_exclusions = [raw_model_exclusions]
                        elif not isinstance(raw_model_exclusions, list):
                            raw_model_exclusions = []
                        args = {
                            **args,
                            "exclude_terms": catalog_service.normalize_exclusion_terms(
                                [*raw_model_exclusions, *message_exclusions]
                            ),
                        }
                        args.pop("exclude", None)

                if call["parse_error"]:
                    yield sse_event("tool_call", {"call_id": call_id, "name": name, "arguments": {}})
                    result: dict[str, Any] = {
                        "ok": False,
                        "error": {
                            "code": "VALIDATION_ERROR",
                            "message": "Tool arguments were not valid JSON",
                            "details": {},
                        },
                    }
                    duration_ms = 0
                elif name == "ask_clarification":
                    yield sse_event("tool_call", {"call_id": call_id, "name": name, "arguments": args})
                    question = str(args.get("question") or "").strip() or "Could you clarify what you would like to order?"
                    raw_options = args.get("options")
                    options = (
                        [str(option).strip() for option in raw_options if str(option).strip()]
                        if isinstance(raw_options, list)
                        else []
                    )
                    result = {"ok": True, "question": question, "options": options}
                    duration_ms = 0
                    trace.append(_trace_entry(call_id, name, args, True, duration_ms, "clarification question"))
                    yield sse_event(
                        "tool_result",
                        {"call_id": call_id, "name": name, "ok": True, "duration_ms": duration_ms, "result": result},
                    )
                    yield sse_event("clarification", {"question": question, "options": options})
                    clarification_question = question
                    if not (pending_action and pending_action.get("type") == "cart_replace_confirmation"):
                        pending_action = {"type": "clarification"}
                    ended_with = "clarification"
                    stop_turn = True
                    break
                else:
                    yield sse_event("tool_call", {"call_id": call_id, "name": name, "arguments": args})
                    tool_started = time.monotonic()
                    if name == "place_order":
                        decision = gate_decision(pending_for_gate, user_message, name, args)
                        if not decision.allow:
                            result = {"ok": False, "error": decision.error}
                        else:
                            result = await _execute_agent_tool(user_uuid, name, args)
                    else:
                        if (
                            pending_for_gate
                            and pending_for_gate.get("type") == "preview_confirmation"
                            and is_explicit_yes(user_message)
                            and name in ("add_to_cart", "preview_order")
                        ):
                            result = {
                                "ok": False,
                                "error": {
                                    "code": "EXPLICIT_CONFIRMATION_REQUIRED",
                                    "message": (
                                        "The user already confirmed the pending preview. Call place_order with the "
                                        "pending confirmation_id instead of modifying the cart."
                                    ),
                                    "details": {
                                        "pending_confirmation_id": pending_for_gate.get("confirmation_id"),
                                    },
                                },
                            }
                        else:
                            blocked_error: dict[str, Any] | None = None
                            pending_dish_id = str(
                                (pending_for_gate or {}).get("dish_id") or ""
                                if isinstance(pending_for_gate, dict)
                                else ""
                            )
                            confirmed_cart_replace = bool(
                                pending_for_gate
                                and pending_for_gate.get("type") == "cart_replace_confirmation"
                                and is_explicit_yes(user_message)
                                and name == "add_to_cart"
                                and bool(args.get("replace_cart"))
                                and args.get("mode") != "remove"
                                and (
                                    not pending_dish_id
                                    or str(args.get("dish_id") or "") == pending_dish_id
                                )
                            )
                            if (
                                unsupported_cuisine is not None
                                and name in ("search_restaurants", "get_menu", "add_to_cart", "preview_order")
                                and not (name == "add_to_cart" and args.get("mode") == "remove")
                            ):
                                supported = ", ".join(unsupported_cuisine["supported_cuisines"])
                                alternatives = ", ".join(unsupported_cuisine["closest_alternatives"])
                                blocked_error = {
                                    "code": "CUISINE_NOT_AVAILABLE",
                                    "message": (
                                        f"{unsupported_cuisine['requested_cuisine']} cuisine is not available in "
                                        "Twiggy's catalog. Do not guess or silently substitute another cuisine and "
                                        "do not replace the cart. Tell the user it is unavailable, mention supported "
                                        f"cuisines ({supported}), propose closest alternatives ({alternatives}) "
                                        "explicitly framed as alternatives (e.g. 'Western isn't available; as an "
                                        "alternative, ...'), and ask whether they want to explore one before searching "
                                        "or adding anything."
                                    ),
                                    "details": unsupported_cuisine,
                                }
                            if (
                                blocked_error is None
                                and unavailable_exact_request is not None
                                and name in ("add_to_cart", "preview_order")
                                and not (name == "add_to_cart" and args.get("mode") == "remove")
                            ):
                                requested = unavailable_exact_request.get("requested") or "that item"
                                alternatives = unavailable_exact_request.get("alternatives") or []
                                alternatives_text = (
                                    ", ".join(str(item) for item in alternatives[:4])
                                    if alternatives
                                    else "the closest compatible dishes in your search results"
                                )
                                blocked_error = {
                                    "code": "SUBSTITUTION_CONFIRMATION_REQUIRED",
                                    "message": (
                                        f"The user asked for {requested}, but there is no exact match in the "
                                        "catalog. Do not add or preview a substitute automatically. Tell the user "
                                        f"{requested} is unavailable, list alternatives ({alternatives_text}), "
                                        "and ask whether they want one of those or something else. Only add after "
                                        "the user explicitly chooses an alternative."
                                    ),
                                    "details": {
                                        **unavailable_exact_request,
                                        "requires_user_choice": True,
                                    },
                                }
                            if (
                                blocked_error is None
                                and name == "add_to_cart"
                                and bool(args.get("replace_cart"))
                                and not explicitly_requests_cart_replace(user_message)
                                and not confirmed_cart_replace
                            ):
                                cart_summary = await _current_cart_summary(user_uuid)
                                if cart_summary["item_count"] > 0:
                                    pending_action = {
                                        "type": "cart_replace_confirmation",
                                        "dish_id": str(args.get("dish_id") or ""),
                                        "quantity": args.get("quantity", 1),
                                        "mode": str(args.get("mode") or "add"),
                                        "cart_item_count": cart_summary["item_count"],
                                        "current_restaurant_id": cart_summary["restaurant_id"],
                                        "current_restaurant_name": cart_summary["restaurant_name"],
                                    }
                                    blocked_error = {
                                        "code": "CART_REPLACE_REQUIRES_CONFIRMATION",
                                        "message": (
                                            "Your cart already has items. Do not replace it unless the user explicitly "
                                            "asks to clear/replace the cart or switch restaurants. For additive "
                                            "requests, call add_to_cart with replace_cart=false and mode='add' to keep "
                                            "the existing items. If the dish is from another restaurant, explain that "
                                            "the cart holds one restaurant at a time and ask before replacing. If the "
                                            "original request was for an unavailable cuisine and you are offering this "
                                            "dish as an alternative, explicitly say that cuisine is unavailable and label "
                                            "the dish as an alternative before asking to clear/switch."
                                        ),
                                        "details": {
                                            **cart_summary,
                                            "additive_intent": is_additive_request(user_message),
                                            "requires_explicit_confirmation": True,
                                        },
                                    }
                            if (
                                blocked_error is None
                                and name == "add_to_cart"
                                and args.get("mode") != "remove"
                                and requested_eta is not None
                            ):
                                dish_eta = await _dish_eta_for_user(user_uuid, str(args.get("dish_id") or ""))
                                if dish_eta is not None and dish_eta["eta_minutes"] > requested_eta:
                                    blocked_error = {
                                        "code": "ETA_CONSTRAINT_EXCEEDED",
                                        "message": (
                                            f"{dish_eta['dish_name']} arrives in {dish_eta['eta_minutes']} minutes, "
                                            f"which exceeds the user's requested limit of {requested_eta} minutes. "
                                            "Do not add it silently. Choose a compatible dish whose eta_minutes is "
                                            f"<= {requested_eta}; if none exists, tell the user there is no match "
                                            "within that time and ask whether to relax the ETA."
                                        ),
                                        "details": {
                                            **dish_eta,
                                            "requested_max_eta_minutes": requested_eta,
                                        },
                                    }
                            if (
                                blocked_error is None
                                and name == "add_to_cart"
                                and args.get("mode") != "remove"
                                and message_exclusions
                            ):
                                dish_meta = await _dish_eta_for_user(user_uuid, str(args.get("dish_id") or ""))
                                if dish_meta is not None and catalog_service.matches_exclusions(
                                    " ".join(
                                        [
                                            str(dish_meta["dish_name"]),
                                            str(dish_meta["restaurant_name"]),
                                            str(dish_meta["restaurant_cuisine"]),
                                        ]
                                    ),
                                    message_exclusions,
                                ):
                                    blocked_error = {
                                        "code": "EXCLUSION_VIOLATION",
                                        "message": (
                                            f"{dish_meta['dish_name']} matches the user's negative constraint "
                                            f"(excluded: {', '.join(message_exclusions)}). Do not add it or silently "
                                            "substitute another excluded item. Choose a compatible dish that does not "
                                            "match the exclusions; if none exists, tell the user there is no match "
                                            "and ask whether they want to relax a constraint."
                                        ),
                                        "details": {
                                            "dish_id": dish_meta["dish_id"],
                                            "dish_name": dish_meta["dish_name"],
                                            "restaurant_id": dish_meta["restaurant_id"],
                                            "restaurant_name": dish_meta["restaurant_name"],
                                            "excluded_terms": message_exclusions,
                                        },
                                    }
                            if blocked_error is None and name == "preview_order" and requested_eta is not None:
                                cart_eta = await _current_cart_eta_summary(user_uuid)
                                if (
                                    cart_eta["item_count"] > 0
                                    and cart_eta["eta_minutes"] is not None
                                    and cart_eta["eta_minutes"] > requested_eta
                                ):
                                    blocked_error = {
                                        "code": "ETA_CONSTRAINT_EXCEEDED",
                                        "message": (
                                            f"The cart arrives in {cart_eta['eta_minutes']} minutes, which exceeds "
                                            f"the user's requested limit of {requested_eta} minutes. Do not preview or "
                                            "place it as-is. Replace slower items with dishes that fit the ETA; if none "
                                            "exist, tell the user there is no match within that time and ask whether to "
                                            "relax the ETA."
                                        ),
                                        "details": {
                                            **cart_eta,
                                            "requested_max_eta_minutes": requested_eta,
                                        },
                                    }
                            if blocked_error is not None:
                                result = {"ok": False, "error": blocked_error}
                            elif name in ("search_restaurants", "get_menu"):
                                if discovery_calls >= MAX_DISCOVERY_CALLS:
                                    result = {
                                        "ok": False,
                                        "error": {
                                            "code": "EXPLORATION_LIMIT_REACHED",
                                            "message": (
                                                "Stop searching. Use the information you already have: add the best "
                                                "compatible dish(es) to the cart with add_to_cart, then call preview_order."
                                            ),
                                            "details": {"discovery_calls": discovery_calls},
                                        },
                                    }
                                else:
                                    discovery_calls += 1
                                    result = await _execute_agent_tool(user_uuid, name, args)
                            else:
                                result = await _execute_agent_tool(user_uuid, name, args)
                    duration_ms = int((time.monotonic() - tool_started) * 1000)

                ok = bool(result.get("ok"))
                if (
                    ok
                    and name == "search_restaurants"
                    and unavailable_exact_request is None
                ):
                    unavailable_exact_request = detect_unavailable_exact_request(
                        user_message, args, result
                    )
                if (
                    ok
                    and pending_action
                    and pending_action.get("type") == "cart_replace_confirmation"
                    and name == "add_to_cart"
                    and args.get("mode") != "remove"
                    and (
                        not str(pending_action.get("dish_id") or "")
                        or str(args.get("dish_id") or "") == str(pending_action.get("dish_id") or "")
                    )
                ):
                    pending_action = None
                    pending_for_gate = None
                yield sse_event(
                    "tool_result",
                    {
                        "call_id": call_id,
                        "name": name,
                        "ok": ok,
                        "duration_ms": duration_ms,
                        "result": result,
                    },
                )
                trace.append(_trace_entry(call_id, name, args, ok, duration_ms, _summarize(name, result)))
                messages.append(
                    {"role": "tool", "tool_call_id": call_id, "content": json.dumps(result, ensure_ascii=False)}
                )

                if ok and isinstance(result.get("cart"), dict):
                    yield sse_event("cart", result["cart"])
                if name == "preview_order" and ok:
                    pending_action = {
                        "type": "preview_confirmation",
                        "confirmation_id": result["confirmation_id"],
                        "requires_extra_confirmation": bool(result.get("requires_extra_confirmation")),
                        "total": result.get("total"),
                    }
                    yield sse_event("preview", {key: value for key, value in result.items() if key != "ok"})
                    summary_text = _preview_summary_text(result)
                    if summary_text:
                        prefix = "\n\n" if assistant_text.strip() else ""
                        assistant_text = (
                            assistant_text.rstrip() + prefix + summary_text
                            if assistant_text.strip()
                            else summary_text
                        )
                        yield sse_event("token", {"delta": prefix + summary_text})
                    ended_with = "preview"
                    stop_turn = True
                    break
                if name == "place_order" and ok:
                    pending_action = None
                    pending_for_gate = None
                    order_obj = result.get("order")
                    if isinstance(order_obj, dict):
                        yield sse_event("order", order_obj)
                    order_placed = True
                    cart_out = await _fetch_cart_out(user_uuid)
                    if cart_out is not None:
                        yield sse_event("cart", cart_out)

            if stop_turn:
                break

        if not assistant_text.strip():
            if ended_with == "clarification" and clarification_question:
                fallback = clarification_question
            elif ended_with == "preview":
                fallback = "Here is your order preview. Reply yes to place the order."
            elif order_placed:
                fallback = "Your order has been placed."
            else:
                fallback = FALLBACK_TEXT
            assistant_text = fallback
            yield sse_event("token", {"delta": fallback})
        if (
            not order_placed
            and ended_with in (None, "clarification")
            and assistant_asks_cart_replace(assistant_text)
            and not (
                pending_action
                and pending_action.get("type") == "cart_replace_confirmation"
                and pending_action.get("dish_id")
            )
        ):
            cart_summary = await _current_cart_summary(user_uuid)
            if cart_summary["item_count"] > 0:
                pending_action = {
                    "type": "cart_replace_confirmation",
                    "dish_id": None,
                    "quantity": None,
                    "mode": "add",
                    "cart_item_count": cart_summary["item_count"],
                    "current_restaurant_id": cart_summary["restaurant_id"],
                    "current_restaurant_name": cart_summary["restaurant_name"],
                    "source": "assistant_question",
                }
    except asyncio.CancelledError:
        return
    except ApiError as exc:
        yield sse_event("error", {"error": {"code": exc.code, "message": exc.message, "details": exc.details}})
        if not assistant_text.strip():
            assistant_text = FALLBACK_TEXT
            yield sse_event("token", {"delta": assistant_text})
    except Exception:
        logger.exception("Agent loop failed")
        yield sse_event(
            "error",
            {
                "error": {
                    "code": "LLM_ERROR",
                    "message": "The assistant could not complete the request. Please try again.",
                    "details": {},
                }
            },
        )
        if not assistant_text.strip():
            assistant_text = FALLBACK_TEXT
            yield sse_event("token", {"delta": assistant_text})

    latency_ms = int((time.monotonic() - started) * 1000)
    cost_usd = round(
        prompt_tokens / 1_000_000 * settings.llm_input_cost_per_mtok
        + completion_tokens / 1_000_000 * settings.llm_output_cost_per_mtok,
        6,
    )
    try:
        async with AsyncSessionLocal() as session:
            await finalize_turn(
                session,
                user_id=user_uuid,
                session_id=session_uuid,
                assistant_message_id=assistant_uuid,
                content=assistant_text,
                trace=trace,
                pending_action=pending_action,
                prompt_tokens=prompt_tokens,
                completion_tokens=completion_tokens,
                cost_usd=cost_usd,
                latency_ms=latency_ms,
                model=model_name,
            )
    except Exception:
        logger.exception("Failed to persist chat turn")

    yield sse_event(
        "done",
        {
            "session_id": str(session_uuid),
            "message_id": str(assistant_uuid),
            "pending_action": pending_action,
            "usage": {
                "prompt_tokens": prompt_tokens,
                "completion_tokens": completion_tokens,
                "total_tokens": prompt_tokens + completion_tokens,
                "cost_usd": cost_usd,
            },
        },
    )
