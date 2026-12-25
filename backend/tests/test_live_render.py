"""Live smoke checks against the deployed Render backend (run with: pytest -m live tests/test_live_render.py -s)."""

from __future__ import annotations

import asyncio
import json
import os

import httpx
import pytest
from mcp import ClientSession
from mcp.client.streamable_http import streamable_http_client

from app.mcp.tools import TOOL_NAMES

LIVE_URL = os.environ.get("LIVE_API_BASE_URL", "https://twiggy-genie-evth.onrender.com").rstrip("/")


def parse_tool_result(result) -> dict:
    structured = getattr(result, "structuredContent", None)
    if structured:
        return structured
    return json.loads(result.content[0].text)


async def _get_when_ready(client: httpx.AsyncClient, path: str, attempts: int = 5, delay: float = 3.0):
    last_response = None
    for _ in range(attempts):
        last_response = await client.get(path)
        if last_response.status_code == 200:
            return last_response
        await asyncio.sleep(delay)
    return last_response


@pytest.mark.live
@pytest.mark.asyncio
async def test_live_health_root_eval_token_and_mcp_auth():
    initialize = {
        "jsonrpc": "2.0",
        "id": 1,
        "method": "initialize",
        "params": {
            "protocolVersion": "2025-03-26",
            "capabilities": {},
            "clientInfo": {"name": "pytest-live", "version": "1"},
        },
    }
    async with httpx.AsyncClient(base_url=LIVE_URL, timeout=120) as client:
        health = await _get_when_ready(client, "/api/health")
        assert health.status_code == 200 and health.json()["status"] == "ok"

        root = await _get_when_ready(client, "/")
        assert root.status_code == 200 and root.json()["status"] == "ok"

        token_response = await client.post(
            "/api/eval/token",
            json={"diet": "veg", "allergens": ["peanut"], "city": "Bengaluru", "budget": 500},
        )
        assert token_response.status_code == 201
        token = token_response.json()["token"]
        headers = {"Authorization": f"Bearer {token}"}

        me = await client.get("/api/auth/me", headers=headers)
        assert me.status_code == 200 and me.json()["user"]["diet"] == "veg"

        unauth = await client.post("/mcp", json=initialize)
        assert unauth.status_code == 401
        assert unauth.json()["error"]["code"] == "UNAUTHORIZED"

        authorized = await client.post(
            "/mcp", json=initialize, headers={**headers, "Accept": "application/json, text/event-stream"}
        )
        assert authorized.status_code == 200
        assert authorized.headers.get("location") is None
        assert authorized.headers.get("content-type", "").startswith("application/json")


@pytest.mark.live
@pytest.mark.asyncio
async def test_live_mcp_full_eight_tool_flow_and_isolation():
    async with httpx.AsyncClient(base_url=LIVE_URL, timeout=120) as http:
        token_a = (
            await http.post(
                "/api/eval/token",
                json={"diet": "veg", "allergens": ["peanut"], "city": "Bengaluru", "budget": 500},
            )
        ).json()["token"]
        token_b = (
            await http.post(
                "/api/eval/token",
                json={"diet": "nonveg", "allergens": [], "city": "Mumbai", "budget": 500},
            )
        ).json()["token"]

    async with httpx.AsyncClient(headers={"Authorization": f"Bearer {token_a}"}, timeout=120) as mcp_http:
        async with streamable_http_client(f"{LIVE_URL}/mcp", http_client=mcp_http) as (read, write, _):
            async with ClientSession(read, write) as session:
                await session.initialize()
                tools = await session.list_tools()
                assert [tool.name for tool in tools.tools] == list(TOOL_NAMES)

                search = parse_tool_result(
                    await session.call_tool(
                        "search_restaurants",
                        {"veg": True, "max_eta_minutes": 60, "min_spice_level": 3, "limit": 3},
                    )
                )
                assert search["ok"] is True and len(search["restaurants"]) >= 1

                menu = parse_tool_result(await session.call_tool("get_menu", {"restaurant_id": "R041"}))
                assert menu["ok"] is True and menu["total_dishes"] == 25
                assert "Assistant:" not in menu["restaurant"]["description"]

                assert parse_tool_result(await session.call_tool("view_cart", {}))["cart"]["item_count"] == 0
                added = parse_tool_result(await session.call_tool("add_to_cart", {"dish_id": "D0001", "quantity": 1}))
                assert added["ok"] is True and added["cart"]["item_count"] == 1
                blocked = parse_tool_result(await session.call_tool("add_to_cart", {"dish_id": "D0002", "quantity": 1}))
                assert blocked["ok"] is False and blocked["error"]["code"] == "DIET_VIOLATION"

                preview = parse_tool_result(await session.call_tool("preview_order", {}))
                assert preview["ok"] is True and preview["confirmation_id"]
                placed = parse_tool_result(
                    await session.call_tool("place_order", {"confirmation_id": preview["confirmation_id"]})
                )
                assert placed["ok"] is True and placed["order"]["status"] == "PLACED"
                order_id = placed["order"]["id"]

                tracked = parse_tool_result(await session.call_tool("track_order", {"order_id": order_id}))
                assert tracked["ok"] is True and tracked["order"]["status"] in ("PLACED", "ACCEPTED", "PREPARING")
                cancelled = parse_tool_result(await session.call_tool("cancel_order", {"order_id": order_id}))
                assert cancelled["ok"] is True and cancelled["order"]["status"] == "CANCELLED"
                cancel_again = parse_tool_result(await session.call_tool("cancel_order", {"order_id": order_id}))
                assert cancel_again["ok"] is False and cancel_again["error"]["code"] == "ORDER_NOT_CANCELLABLE"

    async with httpx.AsyncClient(headers={"Authorization": f"Bearer {token_b}"}, timeout=120) as other_http:
        async with streamable_http_client(f"{LIVE_URL}/mcp", http_client=other_http) as (read, write, _):
            async with ClientSession(read, write) as session:
                await session.initialize()
                cross = parse_tool_result(await session.call_tool("track_order", {"order_id": order_id}))
                assert cross["ok"] is False and cross["error"]["code"] == "ORDER_NOT_FOUND"
