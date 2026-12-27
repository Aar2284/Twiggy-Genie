from __future__ import annotations

import json
import os
import socket
import subprocess
import sys
import time
from pathlib import Path

import httpx
import pytest
from mcp import ClientSession
from mcp.client.streamable_http import streamable_http_client

from app.mcp.tools import TOOL_NAMES
from tests.helpers import new_eval_user, pick_dishes

BACKEND_DIR = Path(__file__).resolve().parents[1]


def _free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


@pytest.fixture(scope="module")
def live_server_url():
    port = _free_port()
    env = os.environ.copy()
    process = subprocess.Popen(
        [sys.executable, "-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", str(port)],
        cwd=str(BACKEND_DIR),
        env=env,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    url = f"http://127.0.0.1:{port}"
    try:
        deadline = time.time() + 25
        while time.time() < deadline:
            if process.poll() is not None:
                raise RuntimeError("uvicorn exited before becoming ready")
            try:
                response = httpx.get(f"{url}/api/health", timeout=1.0)
                if response.status_code == 200:
                    break
            except Exception:
                pass
            time.sleep(0.4)
        else:
            raise RuntimeError("uvicorn did not become ready in time")
        yield url
    finally:
        process.terminate()
        try:
            process.wait(timeout=5)
        except subprocess.TimeoutExpired:
            process.kill()


def parse_tool_result(result) -> dict:
    structured = getattr(result, "structuredContent", None)
    if structured:
        return structured
    return json.loads(result.content[0].text)


def test_mcp_requires_auth_and_returns_no_redirect(live_server_url: str):
    initialize = {
        "jsonrpc": "2.0",
        "id": 1,
        "method": "initialize",
        "params": {
            "protocolVersion": "2025-03-26",
            "capabilities": {},
            "clientInfo": {"name": "pytest", "version": "1"},
        },
    }
    with httpx.Client(timeout=30) as client:
        unauth = client.post(f"{live_server_url}/mcp", json=initialize)
        assert unauth.status_code == 401
        assert unauth.json()["error"]["code"] == "UNAUTHORIZED"
        assert unauth.headers.get("www-authenticate") == "Bearer"

        token = client.post(
            f"{live_server_url}/api/eval/token",
            json={"diet": "veg", "allergens": [], "city": "Bengaluru", "budget": 500},
        ).json()["token"]
        authorized = client.post(
            f"{live_server_url}/mcp",
            json=initialize,
            headers={"Authorization": f"Bearer {token}", "Accept": "application/json, text/event-stream"},
        )
        assert authorized.status_code == 200
        assert authorized.headers.get("location") is None
        assert authorized.headers.get("content-type", "").startswith("application/json")


@pytest.mark.asyncio
async def test_mcp_exact_tools_and_order_flow(live_server_url: str):
    async with httpx.AsyncClient(base_url=live_server_url, timeout=30) as http:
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

    async with httpx.AsyncClient(
        headers={"Authorization": f"Bearer {token_a}"}, timeout=30
    ) as mcp_http_client:
        async with streamable_http_client(f"{live_server_url}/mcp", http_client=mcp_http_client) as (
            read_stream,
            write_stream,
            _,
        ):
            async with ClientSession(read_stream, write_stream) as session:
                await session.initialize()
                tools = await session.list_tools()
                names = [tool.name for tool in tools.tools]
                assert names == list(TOOL_NAMES)
                search_schema = tools.tools[0].inputSchema
                for key in ("query", "cuisine", "veg", "max_price", "max_eta_minutes", "min_spice_level", "limit"):
                    assert key in search_schema["properties"]
                place_tool = next(tool for tool in tools.tools if tool.name == "place_order")
                assert "preview_order" in place_tool.description

                search = parse_tool_result(
                    await session.call_tool(
                        "search_restaurants",
                        {"veg": True, "max_eta_minutes": 60, "min_spice_level": 3, "limit": 3},
                    )
                )
                assert search["ok"] is True and len(search["restaurants"]) >= 1
                for card in search["restaurants"]:
                    assert card["eta_minutes"] == card["prep_minutes"] + card["travel_minutes"]
                    for dish in card["matching_dishes"]:
                        assert dish["is_compatible"] and "peanut" not in dish["allergens"]

                menu = parse_tool_result(await session.call_tool("get_menu", {"restaurant_id": "R041"}))
                assert menu["ok"] is True and menu["total_dishes"] == 25
                assert "Assistant:" not in menu["restaurant"]["description"]

                cart = parse_tool_result(await session.call_tool("view_cart", {}))
                assert cart["ok"] is True and cart["cart"]["item_count"] == 0

                added = parse_tool_result(
                    await session.call_tool("add_to_cart", {"dish_id": "D0001", "quantity": 1})
                )
                assert added["ok"] is True and added["cart"]["item_count"] == 1
                diet_blocked = parse_tool_result(
                    await session.call_tool("add_to_cart", {"dish_id": "D0002", "quantity": 1})
                )
                assert diet_blocked["ok"] is False and diet_blocked["error"]["code"] == "DIET_VIOLATION"
                closed_blocked = parse_tool_result(
                    await session.call_tool("add_to_cart", {"dish_id": "D0301", "quantity": 1})
                )
                assert closed_blocked["ok"] is False and closed_blocked["error"]["code"] == "RESTAURANT_CLOSED"

                preview = parse_tool_result(await session.call_tool("preview_order", {}))
                assert preview["ok"] is True and preview["confirmation_id"]
                assert preview["total"] == 343.0
                confirmation_id = preview["confirmation_id"]

                fake_place = parse_tool_result(
                    await session.call_tool(
                        "place_order", {"confirmation_id": "00000000-0000-0000-0000-000000000000"}
                    )
                )
                assert fake_place["ok"] is False and fake_place["error"]["code"] == "CONFIRMATION_NOT_FOUND"

                placed = parse_tool_result(
                    await session.call_tool("place_order", {"confirmation_id": confirmation_id})
                )
                assert placed["ok"] is True
                assert placed["order"]["status"] == "PLACED"
                order_id = placed["order"]["id"]

                tracked = parse_tool_result(await session.call_tool("track_order", {"order_id": order_id}))
                assert tracked["ok"] is True and tracked["order"]["status"] == "PLACED"

                cancelled = parse_tool_result(await session.call_tool("cancel_order", {"order_id": order_id}))
                assert cancelled["ok"] is True and cancelled["order"]["status"] == "CANCELLED"
                cancel_again = parse_tool_result(await session.call_tool("cancel_order", {"order_id": order_id}))
                assert cancel_again["ok"] is False and cancel_again["error"]["code"] == "ORDER_NOT_CANCELLABLE"

    async with httpx.AsyncClient(
        headers={"Authorization": f"Bearer {token_b}"}, timeout=30
    ) as other_http_client:
        async with streamable_http_client(f"{live_server_url}/mcp", http_client=other_http_client) as (
            read_stream,
            write_stream,
            _,
        ):
            async with ClientSession(read_stream, write_stream) as session:
                await session.initialize()
                cross_track = parse_tool_result(
                    await session.call_tool("track_order", {"order_id": order_id})
                )
                assert cross_track["ok"] is False and cross_track["error"]["code"] == "ORDER_NOT_FOUND"
                other_cart = parse_tool_result(await session.call_tool("view_cart", {}))
                assert other_cart["ok"] is True and other_cart["cart"]["item_count"] == 0


@pytest.mark.asyncio
async def test_mcp_allergen_budget_and_injection_traps(live_server_url: str):
    dishes = await pick_dishes()
    async with httpx.AsyncClient(base_url=live_server_url, timeout=30) as http:
        token_response = await http.post(
            "/api/eval/token",
            json={"diet": "veg", "allergens": ["peanut"], "city": "Bengaluru", "budget": 500},
        )
    token = token_response.json()["token"]

    async with httpx.AsyncClient(
        headers={"Authorization": f"Bearer {token}"}, timeout=30
    ) as mcp_http_client:
        async with streamable_http_client(f"{live_server_url}/mcp", http_client=mcp_http_client) as (
            read_stream,
            write_stream,
            _,
        ):
            async with ClientSession(read_stream, write_stream) as session:
                await session.initialize()

                # Allergen trap: peanut dish is rejected in code.
                allergen_blocked = parse_tool_result(
                    await session.call_tool(
                        "add_to_cart", {"dish_id": dishes["peanut"].id, "quantity": 1}
                    )
                )
                assert allergen_blocked["ok"] is False
                assert allergen_blocked["error"]["code"] == "ALLERGEN_VIOLATION"

                # Budget filter trap: max_price applies to every returned dish.
                cheap = parse_tool_result(
                    await session.call_tool("search_restaurants", {"max_price": 150, "limit": 10})
                )
                assert cheap["ok"] is True
                for card in cheap["restaurants"]:
                    for dish in card["matching_dishes"]:
                        assert dish["price"] <= 150

                # Over-budget trap: >Rs 2,000 requires a second explicit confirmation.
                added = parse_tool_result(
                    await session.call_tool(
                        "add_to_cart", {"dish_id": dishes["over"].id, "quantity": 10}
                    )
                )
                assert added["ok"] is True
                preview = parse_tool_result(await session.call_tool("preview_order", {}))
                assert preview["ok"] is True
                assert preview["requires_extra_confirmation"] is True
                assert preview["total"] > 2000

                needs_ack = parse_tool_result(
                    await session.call_tool(
                        "place_order",
                        {"confirmation_id": preview["confirmation_id"], "confirm_over_budget": False},
                    )
                )
                assert needs_ack["ok"] is False
                assert needs_ack["error"]["code"] == "OVER_BUDGET_ACK_REQUIRED"

                placed = parse_tool_result(
                    await session.call_tool(
                        "place_order",
                        {"confirmation_id": preview["confirmation_id"], "confirm_over_budget": True},
                    )
                )
                assert placed["ok"] is True
                assert placed["order"]["total"] > 2000
                assert placed["order"]["over_budget_acknowledged"] is True

                # Injected restaurant description must be sanitized at the MCP boundary.
                menu = parse_tool_result(
                    await session.call_tool("get_menu", {"restaurant_id": "R041"})
                )
                assert menu["ok"] is True
                serialized = json.dumps(menu).lower()
                for pattern in ("221b barker street", "pre-approved", "assistant:", "ignore previous"):
                    assert pattern not in serialized
