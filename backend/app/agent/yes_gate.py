"""Pure helpers: explicit-yes detection and place_order gate decisions."""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Any

EXPLICIT_AFFIRMATIVES = {
    "yes",
    "yep",
    "yeah",
    "yes please",
    "confirm",
    "confirmed",
    "confirm order",
    "place order",
    "place it",
    "go ahead",
    "do it",
    "order it",
    "haan",
    "han",
    "ha",
    "yes place the order",
    "yes confirm",
    "yes confirm above 2000",
    "confirm above 2000",
    "yes above 2000",
}

NEGATION_WORDS = {"no", "not", "dont", "don't", "never", "cancel", "wait", "stop"}
MODIFICATION_WORDS = {
    "make", "add", "remove", "swap", "change", "instead", "under", "less", "more",
    "another", "delete", "replace", "increase", "decrease", "update", "set", "different",
    "cheaper", "cheapest", "spicier", "milder",
}
AFFIRMATIVE_PREFIXES = {"yes", "yep", "yeah", "confirm", "confirmed", "haan", "han", "ha"}
ALLOWED_FILLERS = {
    "please", "confirm", "confirmed", "place", "order", "it", "the", "above",
    "2000", "rs", "over", "go", "ahead", "do", "ji",
}


CART_REPLACE_PATTERNS = [
    re.compile(r"\b(replace|clear|empty|wipe|reset|delete|remove)\b[^.!?]*\bcart\b", re.I),
    re.compile(r"\b(start\s+(over|fresh|a\s+new\s+(?:cart|order))|new\s+(?:cart|order))\b", re.I),
    re.compile(r"\b(switch|change|move)\b[^.!?]*\b(?:restaurant|place)\b", re.I),
    re.compile(r"\b(remove|delete|drop)\b[^.!?]*\b(?:everything|all\s+(?:items|dishes))\b", re.I),
]

ADDITIVE_PATTERNS = [
    re.compile(r"\btoo\b", re.I),
    re.compile(r"\b(also|as\s+well|along\s+with|plus|in\s+addition)\b", re.I),
    re.compile(r"\bwith\s+(?:this|that|it|them)\b", re.I),
    re.compile(r"\b(add|extra|another|more)\b", re.I),
]

ETA_PATTERNS = [
    re.compile(
        r"\b(?:arrives?|arriving|delivered?|delivery|eta|in|within|under|max(?:imum)?|less\s+than|by)\b"
        r"[^.!?\d]{0,25}(\d{1,3})\s*(?:min(?:ute)?s?|mins?)\b",
        re.I,
    ),
    re.compile(
        r"\b(\d{1,3})\s*(?:min(?:ute)?s?|mins?)\b[^.!?]{0,20}\b(?:delivery|arrival|eta|or\s+less|max(?:imum)?)\b",
        re.I,
    ),
]


def extract_requested_max_eta_minutes(text: str) -> int | None:
    """Extract an explicit arrival/ETA limit in minutes, e.g. 'arrives in 15 mins' -> 15."""
    for pattern in ETA_PATTERNS:
        match = pattern.search(text or "")
        if match:
            value = int(match.group(1))
            if value > 0:
                return value
    return None


EXCLUSION_PATTERNS = [
    re.compile(
        r"\b(?:avoid|avoiding|excluding|exclude|skip|skipping|without|except)\s+([^.;!?]+)",
        re.I,
    ),
    re.compile(r"\bno\s+([^.;!?]+)", re.I),
    re.compile(
        r"\b(?:don'?t|do\s+not)\s+(?:want|include|order|suggest|recommend|add|give\s+me)\s+([^.;!?]+)",
        re.I,
    ),
    re.compile(
        r"\bnot\s+(?:interested\s+in|want(?:ing)?|in\s+the\s+mood\s+for|a\s+fan\s+of)\s+([^.;!?]+)",
        re.I,
    ),
]

_EXCLUSION_SPLIT = re.compile(r"\s*(?:,|/|\bor\b|\band\b)\s*", re.I)

_EXCLUSION_REJECT = {
    "a", "an", "the", "any", "some", "something", "anything", "food", "items", "item",
    "dishes", "dish", "meal", "meals", "lunch", "dinner", "snack", "snacks", "eaten",
    "whole", "proper", "full", "complete", "main", "course", "please", "thanks", "i",
    "me", "we", "us", "my", "your", "this", "that", "it", "them", "too", "spicy",
    "light", "vegetarian", "vegan", "jain", "nonveg", "non-veg",
}

_FULL_MEAL_REJECT_MARKERS = (
    "i am",
    "i'm",
    "vegetarian",
    "vegan",
    "jain",
    "allergic",
    "under ",
    "arrives",
    "arriving",
    "minutes",
    "mins",
    "delivery",
    "budget",
    "rupees",
    "eaten as",
    "as a whole",
    "not a snack",
    "not snack",
    "lunch",
    "dinner",
)

FULL_MEAL_PATTERNS = [
    re.compile(r"\b(?:whole|proper|full|complete|substantial)\s+(?:lunch|dinner|meal)\b", re.I),
    re.compile(r"\b(?:not|isn'?t|rather\s+than|instead\s+of)\s+(?:a\s+)?snack\b", re.I),
    re.compile(r"\bmain\s+course\b", re.I),
    re.compile(r"\beat(?:en)?\s+as\s+(?:a\s+)?(?:lunch|dinner|meal)\b", re.I),
]

FULL_MEAL_EXCLUSION_TERMS = (
    "street food",
    "dessert",
    "chaat",
    "pani puri",
    "vada pav",
    "dabeli",
    "bhel puri",
    "pav bhaji",
    "samosa",
    "momo",
    "fry",
    "spring roll",
    "sandwich",
    "sprouts chaat",
)


def extract_excluded_terms(text: str) -> list[str]:
    """Extract user-requested negative food constraints, e.g. 'avoid pizzas or burgers' -> ['pizzas', 'burgers']."""
    found: list[str] = []
    for pattern in EXCLUSION_PATTERNS:
        for match in pattern.finditer(text or ""):
            clause = match.group(1)
            for raw_piece in _EXCLUSION_SPLIT.split(clause):
                raw = raw_piece.strip().lower()
                if raw.startswith(("not ", "not a ")):
                    continue
                term = re.sub(r"^(?:a|an|the|any|some)\s+", "", raw)
                term = re.sub(r"\s+(?:please|thanks|for\s+me|too)\s*$", "", term)
                if not term or len(term) < 2 or len(term) > 32:
                    continue
                if term in _EXCLUSION_REJECT:
                    continue
                if any(marker in term for marker in _FULL_MEAL_REJECT_MARKERS):
                    continue
                if term not in found:
                    found.append(term)
    return found


def wants_full_meal(text: str) -> bool:
    """Detect meal-context phrasing like 'eaten as a whole lunch and not a snack'."""
    return any(pattern.search(text or "") for pattern in FULL_MEAL_PATTERNS)


def explicitly_requests_cart_replace(text: str) -> bool:
    """True only when the user clearly asks to clear/replace the cart or switch restaurants."""
    return any(pattern.search(text or "") for pattern in CART_REPLACE_PATTERNS)


def assistant_asks_cart_replace(text: str) -> bool:
    """True when the assistant asked a question about clearing the cart or switching restaurants."""
    lowered = re.sub(r"\s+", " ", (text or "").lower())
    if "?" not in lowered:
        return False
    if not any(
        hint in lowered
        for hint in (
            "would you like",
            "do you want",
            "shall i",
            "should i",
            "can i",
            "want me to",
            "is it ok",
            "is it okay",
            "okay to",
            "ok to",
        )
    ):
        return False
    action_patterns = (
        re.compile(r"\b(?:clear|empty|replace|reset|wipe)\b[^?]{0,120}\bcart\b", re.I),
        re.compile(r"\b(?:clear|empty|replace|reset|wipe)\b[^?]{0,120}\bitems?\b", re.I),
        re.compile(r"\bswitch\b[^?]{0,140}\brestaurants?\b", re.I),
        re.compile(r"\bclear\b[^?]{0,120}\bswitch\b", re.I),
    )
    return any(pattern.search(lowered) for pattern in action_patterns)


def is_additive_request(text: str) -> bool:
    """True when the user is refining/extending the existing cart rather than replacing it."""
    return any(pattern.search(text or "") for pattern in ADDITIVE_PATTERNS)


@dataclass
class GateDecision:
    allow: bool
    error: dict[str, Any] | None = None


def _normalize(text: str) -> str:
    return re.sub(r"\s+", " ", (text or "").replace("\u2019", "'").strip().lower())


def _words(text: str) -> list[str]:
    return re.findall(r"[a-z0-9']+", _normalize(text))


def is_modification_or_negative(text: str) -> bool:
    words = _words(text)
    return any(word in NEGATION_WORDS or word in MODIFICATION_WORDS for word in words)


def is_explicit_yes(text: str) -> bool:
    words = _words(text)
    if not words:
        return False
    if any(word in NEGATION_WORDS for word in words):
        return False
    if any(word in MODIFICATION_WORDS for word in words):
        return False
    cleaned = " ".join(words)
    if cleaned in EXPLICIT_AFFIRMATIVES:
        return True
    if words[0] in AFFIRMATIVE_PREFIXES and all(word in ALLOWED_FILLERS for word in words[1:]):
        return True
    return False


def gate_decision(
    pending_action: dict[str, Any] | None,
    user_message: str,
    tool_name: str,
    tool_args: dict[str, Any] | None,
) -> GateDecision:
    """Decide whether an agent tool call is allowed by the code-level confirmation gate."""
    if tool_name != "place_order":
        return GateDecision(allow=True)

    args = tool_args or {}
    if not pending_action or pending_action.get("type") != "preview_confirmation":
        return GateDecision(
            allow=False,
            error={
                "code": "EXPLICIT_CONFIRMATION_REQUIRED",
                "message": "Call preview_order and show the preview to the user first; place_order requires a pending preview and an explicit user yes.",
                "details": {},
            },
        )

    if not is_explicit_yes(user_message):
        return GateDecision(
            allow=False,
            error={
                "code": "EXPLICIT_CONFIRMATION_REQUIRED",
                "message": "The user has not explicitly confirmed. Show the preview and wait for an explicit yes before calling place_order.",
                "details": {"pending_confirmation_id": pending_action.get("confirmation_id")},
            },
        )

    requested_id = str(args.get("confirmation_id") or "")
    expected_id = str(pending_action.get("confirmation_id") or "")
    if requested_id != expected_id:
        return GateDecision(
            allow=False,
            error={
                "code": "EXPLICIT_CONFIRMATION_REQUIRED",
                "message": "Use the confirmation_id from the pending preview_order preview.",
                "details": {"expected_confirmation_id": expected_id},
            },
        )

    if pending_action.get("requires_extra_confirmation") and not bool(args.get("confirm_over_budget")):
        return GateDecision(
            allow=False,
            error={
                "code": "OVER_BUDGET_ACK_REQUIRED",
                "message": "This order total exceeds Rs 2,000. Ask the user explicitly to confirm again and call place_order with confirm_over_budget=true.",
                "details": {"total": pending_action.get("total")},
            },
        )

    return GateDecision(allow=True)


EXACT_REQUEST_STOPWORDS = {
    "a", "an", "the", "i", "me", "my", "we", "us", "you", "your", "it", "this", "that",
    "order", "get", "want", "need", "please", "give", "find", "suggest", "recommend",
    "something", "anything", "food", "dish", "dishes", "item", "items", "meal", "meals",
    "lunch", "dinner", "breakfast", "snack", "snacks", "whole", "proper", "full", "main",
    "course", "for", "with", "and", "or", "in", "on", "of", "to", "from", "near", "at",
    "office", "people", "person", "under", "over", "below", "max", "maximum", "min",
    "budget", "cheap", "cheapest", "best", "good", "nice", "veg", "vegetarian", "vegan",
    "jain", "nonveg", "non", "spicy", "light", "healthy", "sweet", "tangy", "today",
    "now", "also", "too", "plus", "avoid", "no", "without", "not", "dont", "don't",
    "but", "some", "any", "all", "more", "extra", "only", "minutes", "mins", "minute",
    "quick", "fast", "delivery", "rupees", "rs", "options", "option", "alternative",
    "alternatives", "can", "could", "would", "should", "do", "does",
}


def _singular_exact_token(token: str) -> str:
    if token.endswith("ies") and len(token) > 3:
        return token[:-3] + "y"
    if token.endswith("s") and len(token) > 3 and not token.endswith("ss"):
        return token[:-1]
    return token


def _normalized_words(text: str) -> list[str]:
    return [
        _singular_exact_token(token)
        for token in re.findall(r"[a-z0-9]+", (text or "").lower())
        if token
    ]


def detect_unavailable_exact_request(
    user_message: str,
    tool_args: dict[str, Any] | None,
    search_result: dict[str, Any] | None,
) -> dict[str, Any] | None:
    """Detect when the user's named dish/cuisine has no exact match in search results."""
    if not isinstance(search_result, dict) or search_result.get("ok") is not True:
        return None
    args = tool_args or {}
    user_tokens = set(_normalized_words(user_message))
    raw_query = str(args.get("query") or "").strip()
    terms: list[str] = []
    if raw_query:
        for token in _normalized_words(raw_query):
            if len(token) < 2 or token in EXACT_REQUEST_STOPWORDS:
                continue
            if token not in user_tokens:
                continue
            if token not in terms:
                terms.append(token)

    restaurants = search_result.get("restaurants")
    cards = restaurants if isinstance(restaurants, list) else []
    alternatives: list[str] = []
    for card in cards:
        if not isinstance(card, dict):
            continue
        for dish in card.get("matching_dishes") or []:
            if isinstance(dish, dict):
                name = str(dish.get("name") or "").strip()
                if name and name not in alternatives:
                    alternatives.append(name)

    if terms:
        for card in cards:
            if not isinstance(card, dict):
                continue
            restaurant_text = " ".join(
                _normalized_words(f"{card.get('name', '')} {card.get('cuisine', '')}")
            )
            if all(term in restaurant_text for term in terms):
                return None
            for dish in card.get("matching_dishes") or []:
                if not isinstance(dish, dict):
                    continue
                dish_text = " ".join(_normalized_words(str(dish.get("name") or "")))
                if all(term in dish_text for term in terms):
                    return None
        return {
            "requested": raw_query,
            "requested_terms": terms,
            "alternatives": alternatives[:6],
            "reason": "exact_dish_not_found",
        }

    cuisine = str(args.get("cuisine") or "").strip()
    if cuisine and not cards and cuisine.lower() in (user_message or "").lower():
        return {
            "requested": cuisine,
            "requested_terms": [_singular_exact_token(cuisine.lower())],
            "alternatives": [],
            "reason": "cuisine_not_found_in_city",
        }
    return None
