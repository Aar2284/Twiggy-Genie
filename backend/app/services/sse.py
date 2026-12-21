"""SSE event formatting and no-buffer response headers."""

from __future__ import annotations

import json
from typing import Any

NO_BUFFER_HEADERS = {
    "Cache-Control": "no-cache, no-transform",
    "Connection": "keep-alive",
    "X-Accel-Buffering": "no",
}


def _json_default(value: Any) -> Any:
    if hasattr(value, "model_dump"):
        return value.model_dump(mode="json")
    if hasattr(value, "isoformat"):
        return value.isoformat()
    return str(value)


def sse_event(event: str, data: Any, *, event_id: str | None = None) -> str:
    if hasattr(data, "model_dump"):
        data = data.model_dump(mode="json")
    payload = json.dumps(data, separators=(",", ":"), default=_json_default)
    lines = []
    if event_id is not None:
        lines.append(f"id: {event_id}")
    lines.append(f"event: {event}")
    lines.append(f"data: {payload}")
    return "\n".join(lines) + "\n\n"


def sse_ping() -> str:
    return ": ping\n\n"
