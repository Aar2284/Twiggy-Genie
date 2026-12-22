from __future__ import annotations

import json
from typing import Any

import httpx
from sqlalchemy import select, text

from app.agent.provider import StreamChunk, ToolCallDelta, Usage
from app.db import AsyncSessionLocal
from app.models import Dish, Restaurant


async def new_eval_user(
    client: httpx.AsyncClient,
    *,
    diet: str = "veg",
    allergens: list[str] | None = None,
    city: str = "Bengaluru",
    budget: float = 500,
) -> tuple[dict[str, str], str, str]:
    payload = {
        "diet": diet,
        "allergens": allergens if allergens is not None else [],
        "city": city,
        "budget": budget,
    }
    response = await client.post("/api/eval/token", json=payload)
    assert response.status_code == 201, response.text
    data = response.json()
    return {"Authorization": f"Bearer {data['token']}"}, data["token"], data["user_id"]


async def read_sse(response: httpx.Response) -> list[dict[str, Any]]:
    events: list[dict[str, Any]] = []
    current: dict[str, Any] = {}
    async for line in response.aiter_lines():
        if line == "":
            if current:
                events.append(current)
                current = {}
        elif line.startswith("event:"):
            current["event"] = line.split(":", 1)[1].strip()
        elif line.startswith("data:"):
            current["data"] = json.loads(line.split(":", 1)[1].strip())
        elif line.startswith("id:"):
            current["id"] = line.split(":", 1)[1].strip()
    if current:
        events.append(current)
    return events


class FakeProvider:
    model_name = "fake-model"

    def __init__(self, scripts: list[Any]) -> None:
        self.scripts = scripts
        self.calls = 0

    async def stream(self, messages: list[dict[str, Any]], tools: list[dict[str, Any]]):
        script = self.scripts[self.calls] if self.calls < len(self.scripts) else []
        self.calls += 1
        if script == "RAISE":
            raise RuntimeError("fake provider failure")
        for item in script:
            kind = item[0]
            if kind == "text":
                yield StreamChunk(
                    text=item[1],
                    usage=Usage(prompt_tokens=10, completion_tokens=5, total_tokens=15),
                )
            elif kind == "tool":
                _, name, args = item
                yield StreamChunk(
                    tool_call_deltas=[
                        ToolCallDelta(
                            index=0,
                            id=f"call_{self.calls}_{name}",
                            name=name,
                            arguments=json.dumps(args),
                        )
                    ],
                    usage=Usage(prompt_tokens=10, completion_tokens=5, total_tokens=15),
                )


async def run_chat_turn(
    client: httpx.AsyncClient,
    headers: dict[str, str],
    message: str,
    scripts: list[Any],
    session_id: str | None,
    monkeypatch,
) -> dict[str, Any]:
    import app.agent.loop as loop_module

    fake = FakeProvider(scripts)
    monkeypatch.setattr(loop_module, "get_provider", lambda: fake)
    async with client.stream(
        "POST",
        "/api/chat/stream",
        headers=headers,
        json={"session_id": session_id, "message": message},
    ) as response:
        assert response.status_code == 200, await response.aread()
        events = await read_sse(response)
    meta = next(event for event in events if event["event"] == "meta")
    done = next(event for event in events if event["event"] == "done")
    return {
        "events": events,
        "names": [event["event"] for event in events],
        "meta": meta["data"],
        "done": done["data"],
    }


def event_data(result: dict[str, Any], event_name: str) -> dict[str, Any] | None:
    for event in result["events"]:
        if event["event"] == event_name:
            return event["data"]
    return None


def tool_result_for(result: dict[str, Any], tool_name: str) -> dict[str, Any]:
    for event in result["events"]:
        if event["event"] == "tool_result" and event["data"]["name"] == tool_name:
            return event["data"]["result"]
    raise AssertionError(f"no tool_result for {tool_name}")


async def db_execute(sql: str, params: dict[str, Any] | None = None) -> None:
    async with AsyncSessionLocal() as session:
        await session.execute(text(sql), params or {})
        await session.commit()


async def pick_dishes() -> dict[str, Dish]:
    async with AsyncSessionLocal() as session:
        rows = (
            await session.execute(
                select(Dish, Restaurant).join(Restaurant, Dish.restaurant_id == Restaurant.id)
            )
        ).all()
    open_bengaluru = [(dish, restaurant) for dish, restaurant in rows if restaurant.city == "Bengaluru" and restaurant.is_open]
    other_veg = next(
        dish
        for dish, restaurant in open_bengaluru
        if restaurant.id != "R001" and dish.veg_type == "veg" and "peanut" not in (dish.allergens or [])
    )
    closed = next(dish for dish, restaurant in rows if not restaurant.is_open and dish.veg_type == "veg")
    peanut = next(
        dish for dish, restaurant in open_bengaluru if "peanut" in (dish.allergens or []) and dish.veg_type == "veg"
    )
    over = next(
        (
            dish
            for dish, _ in open_bengaluru
            if dish.veg_type == "veg"
            and "paneer" in dish.name.lower()
            and "biryani" in dish.name.lower()
            and "peanut" not in (dish.allergens or [])
            and dish.price * 10 > 2000
        ),
        None,
    ) or next(
        dish
        for dish, _ in open_bengaluru
        if dish.veg_type == "veg" and "peanut" not in (dish.allergens or []) and dish.price * 10 > 2000
    )
    return {"other_veg": other_veg, "closed": closed, "peanut": peanut, "over": over}
