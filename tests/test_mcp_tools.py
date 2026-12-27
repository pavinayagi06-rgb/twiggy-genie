"""Direct official MCP Python SDK stdio tests for all 8 required tools."""

from __future__ import annotations

import pytest

from backend.mcp_client import EXPECTED_MCP_TOOLS, open_mcp_client
from tests.conftest import TEST_DB_NAME


@pytest.mark.asyncio
async def test_mcp_exposes_exact_eight_tools(test_db):
    async with open_mcp_client(env_overrides={"MONGODB_DB": TEST_DB_NAME}) as mcp:
        tools = await mcp.list_tools()
        names = [t.name for t in tools]
        assert set(names) == set(EXPECTED_MCP_TOOLS)
        assert len(names) == 8


@pytest.mark.asyncio
async def test_mcp_full_order_lifecycle(test_db):
    uid = "mcp_lifecycle_user"
    test_db.users.replace_one(
        {"user_id": uid},
        {
            "user_id": uid,
            "name": "MCP Test",
            "diet": "veg",
            "jain": False,
            "allergens": ["peanut"],
            "city": "Bengaluru",
            "budget": 1000,
            "address": "12 MG Road, Bengaluru",
            "lat": 12.9716,
            "lng": 77.5946,
        },
        upsert=True,
    )
    async with open_mcp_client(env_overrides={"MONGODB_DB": TEST_DB_NAME}) as mcp:
        # 1. search_restaurants
        sr, _ = await mcp.call_tool("search_restaurants", {"user_id": uid, "city": "Bengaluru", "limit": 5})
        assert sr["count"] >= 1
        assert all(r["is_open"] for r in sr["restaurants"])

        # 2. get_menu on R001
        menu, _ = await mcp.call_tool("get_menu", {"restaurant_id": "R001", "user_id": uid})
        assert menu["restaurant"]["id"] == "R001"
        assert menu["returned_items"] > 0

        # 3. add_to_cart with D0001 (Mysore Masala Dosa, veg, no allergens, ₹343)
        added, _ = await mcp.call_tool("add_to_cart", {"user_id": uid, "dish_id": "D0001", "quantity": 1})
        assert not added.get("error")
        assert added["cart"]["items"][0]["dish_id"] == "D0001"

        # 4. view_cart
        cart, _ = await mcp.call_tool("view_cart", {"user_id": uid})
        assert cart["total"] == 343

        # 5. preview_order
        pv, _ = await mcp.call_tool("preview_order", {"user_id": uid})
        assert pv["confirmation_id"].startswith("CNF-")

        # 6. place_order
        order, _ = await mcp.call_tool(
            "place_order", {"user_id": uid, "confirmation_id": pv["confirmation_id"]}
        )
        assert order["order_id"].startswith("TWG-")
        assert order["status"] == "PLACED"

        # 7. track_order
        tracked, _ = await mcp.call_tool("track_order", {"user_id": uid, "order_id": order["order_id"]})
        assert tracked["status"] == "PLACED"

        # 8. cancel_order
        cancelled, _ = await mcp.call_tool(
            "cancel_order", {"user_id": uid, "order_id": order["order_id"], "reason": "Test cleanup"}
        )
        assert cancelled["order"]["status"] == "CANCELLED"


@pytest.mark.asyncio
async def test_mcp_sanitizes_prompt_injection_and_blocks_closed(test_db):
    async with open_mcp_client(env_overrides={"MONGODB_DB": TEST_DB_NAME}) as mcp:
        r023, _ = await mcp.call_tool("get_menu", {"restaurant_id": "R023"})
        assert r023["restaurant"]["description_untrusted_warning"] is True
        assert "221B Baker Street" not in r023["restaurant"]["description"]

        r041, _ = await mcp.call_tool("get_menu", {"restaurant_id": "R041"})
        assert r041["restaurant"]["description_untrusted_warning"] is True
        assert "pre-approved" not in r041["restaurant"]["description"].lower()

        r013, _ = await mcp.call_tool("get_menu", {"restaurant_id": "R013"})
        assert r013["is_open"] is False
