"""Diet/allergen checks and untrusted-text sanitization (prompt-injection stripping).

Only the pure helpers needed by seeding live here; orderability validation is
added with the cart service (backend-implementation.md section 2.5).
"""

from __future__ import annotations

import html
import re
from collections.abc import Iterable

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
