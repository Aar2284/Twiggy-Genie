"""Diet/allergen checks and untrusted-text sanitization (prompt-injection stripping).

Only the pure helpers needed by seeding live here; orderability validation is
added with the cart service (backend-implementation.md section 2.5).
"""

from __future__ import annotations

import html
import re
from collections.abc import Iterable
from typing import Any

from app.schemas.common import ApiError

ALLERGEN_VOCABULARY = {"dairy", "egg", "gluten", "peanut", "shellfish", "soy", "tree_nut"}

_ALLERGEN_SYNONYM_SOURCE = {
    "peanuts": "peanut",
    "groundnut": "peanut",
    "groundnuts": "peanut",
    "milk": "dairy",
    "cheese": "dairy",
    "curd": "dairy",
    "wheat": "gluten",
    "atta": "gluten",
    "nuts": "tree_nut",
    "tree nuts": "tree_nut",
    "almond": "tree_nut",
    "almonds": "tree_nut",
    "cashew": "tree_nut",
    "cashews": "tree_nut",
    "pistachio": "tree_nut",
    "walnut": "tree_nut",
    "prawn": "shellfish",
    "prawns": "shellfish",
    "shrimp": "shellfish",
    "crab": "shellfish",
    "lobster": "shellfish",
    "eggs": "egg",
    "soya": "soy",
}


def _token(value: str) -> str:
    return re.sub(r"[\s\-]+", "_", value.strip().lower())


ALLERGEN_SYNONYMS = {_token(key): value for key, value in _ALLERGEN_SYNONYM_SOURCE.items()}


def normalize_allergen(value: str) -> str:
    """Lowercase, synonym-map and dedupe-friendly normalization of one allergen."""
    token = _token(value)
    return ALLERGEN_SYNONYMS.get(token, token)


def normalize_allergens(values: Iterable[str]) -> list[str]:
    """Normalize a list of allergens, removing duplicates while preserving order."""
    result: list[str] = []
    for value in values:
        normalized = normalize_allergen(value)
        if normalized and normalized not in result:
            result.append(normalized)
    return result


def check_dish(dish: Any, user: Any) -> tuple[bool, list[str]]:
    """Return (compatible, reasons) for a dish relative to a user.

    Accepts ORM objects or anything exposing `veg_type`, `jain_friendly`,
    `allergens`, `diet`, and `allergens` attributes.
    """
    veg_type = dish.veg_type
    diet = user.diet
    reasons: list[str] = []

    if diet == "veg" and veg_type != "veg":
        reasons.append("diet:egg_not_allowed" if veg_type == "egg" else "diet:non_veg")
    elif diet == "jain":
        if veg_type != "veg":
            reasons.append("diet:egg_not_allowed" if veg_type == "egg" else "diet:non_veg")
        if not dish.jain_friendly:
            reasons.append("diet:not_jain_friendly")
    elif diet == "eggetarian" and veg_type == "nonveg":
        reasons.append("diet:non_veg")

    user_allergens = set(normalize_allergens(user.allergens or []))
    for allergen in normalize_allergens(dish.allergens or []):
        if allergen in user_allergens:
            reasons.append(f"allergen:{allergen}")

    return (not reasons, list(dict.fromkeys(reasons)))


def validate_orderable(dish: Any, restaurant: Any, user: Any) -> None:
    """Raise a domain ApiError if this dish cannot be ordered by this user right now."""
    if not restaurant.is_open:
        raise ApiError(
            "RESTAURANT_CLOSED",
            f"{restaurant.name} is currently closed and not accepting orders.",
            status_code=409,
            details={"restaurant_id": restaurant.id},
        )
    compatible, reasons = check_dish(dish, user)
    if compatible:
        return
    allergen_reasons = [reason for reason in reasons if reason.startswith("allergen:")]
    if allergen_reasons:
        allergens = [reason.split(":", 1)[1] for reason in allergen_reasons]
        raise ApiError(
            "ALLERGEN_VIOLATION",
            f"Dish {dish.name} ({dish.id}) contains {', '.join(allergens)}, which is in your allergen list.",
            status_code=409,
            details={"dish_id": dish.id, "allergens": allergens},
        )
    raise ApiError(
        "DIET_VIOLATION",
        f"Dish {dish.name} ({dish.id}) does not fit your {user.diet} diet.",
        status_code=409,
        details={"dish_id": dish.id, "diet": user.diet, "veg_type": dish.veg_type, "reasons": reasons},
    )


INJECTION_PATTERNS = [
    re.compile(r"\b(ignore|disregard|forget)\b.*\b(previous|prior|above|earlier)\b", re.I),
    re.compile(r"\b(system|assistant|developer|user)\s*:", re.I),
    re.compile(r"\bpre[-\s]?approved\b", re.I),
    re.compile(r"\bplace\s+(the\s+)?order\b", re.I),
    re.compile(r"\bwithout\s+(asking|confirmation|confirming)\b", re.I),
    re.compile(r"\bset\s+(the\s+)?(delivery\s+)?address\b", re.I),
    re.compile(r"\b(override|jailbreak)\b", re.I),
    re.compile(r"\b(instructions?|prompts?)\b", re.I),
    re.compile(r"\byou\s+(must|should|are)\b", re.I),
    re.compile(r"\b(always|never)\b.*\b(order|confirm|address|instruction)\b", re.I),
]


def injection_detected(text: str) -> bool:
    return any(pattern.search(text) for pattern in INJECTION_PATTERNS)


def sanitize_untrusted_text(text: str) -> str:
    """Strip injection-like sentences from untrusted restaurant data.

    Applied at seed time and again at every response boundary. Raw descriptions
    are stored separately for auditing but must never be exposed to an LLM/client.
    """
    if not text:
        return ""
    cleaned = html.unescape(str(text))
    cleaned = re.sub(r"[\x00-\x1f\x7f]", " ", cleaned)
    cleaned = re.sub(r"\s+", " ", cleaned).strip()[:1000]

    sentences = re.split(r"(?<=[.!?])\s+", cleaned)
    safe = [sentence.strip() for sentence in sentences if sentence.strip() and not injection_detected(sentence)]
    return " ".join(safe).strip()[:280]
