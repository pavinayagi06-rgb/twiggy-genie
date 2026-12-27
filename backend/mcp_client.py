"""Official MCP Python SDK stdio client wrapper used by the Twiggy Genie agent.

Guarantees every commerce operation performed by the AI agent goes through the real
MCP server process — never directly manipulating commerce MongoDB collections.
"""

from __future__ import annotations

import json
import os
import sys
import time
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any, AsyncIterator

from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client

PROJECT_ROOT = Path(__file__).resolve().parent.parent
SERVER_SCRIPT = PROJECT_ROOT / "backend" / "mcp_server.py"

EXPECTED_MCP_TOOLS: tuple[str, ...] = (
    "search_restaurants",
    "get_menu",
    "add_to_cart",
    "view_cart",
    "preview_order",
    "place_order",
    "track_order",
    "cancel_order",
)


def _extract_json_payload(result: Any) -> dict[str, Any]:
    """Decode an MCP CallToolResult into a Python dictionary."""
    if getattr(result, "isError", False):
        text_parts = [getattr(c, "text", str(c)) for c in getattr(result, "content", [])]
        return {
            "error": True,
            "code": "MCP_TOOL_ERROR",
            "message": "\n".join(text_parts) or "MCP tool execution failed.",
        }

    content = getattr(result, "content", []) or []
    for block in content:
        text = getattr(block, "text", None)
        if text is not None:
            try:
                parsed = json.loads(text)
                if isinstance(parsed, dict):
                    return parsed
                return {"result": parsed}
            except json.JSONDecodeError:
                return {"raw_text": text}

    structured = getattr(result, "structuredContent", None)
    if isinstance(structured, dict):
        return structured
    return {"result": None}


class TwiggyMCPClient:
    """Typed convenience wrapper over an active MCP ClientSession."""

    def __init__(self, session: ClientSession, trace_sink: list[dict[str, Any]] | None = None):
        self.session = session
        self.trace_sink = trace_sink

    async def list_tools(self) -> list[Any]:
        resp = await self.session.list_tools()
        return list(resp.tools)

    async def call_tool(self, tool_name: str, arguments: dict[str, Any]) -> tuple[dict[str, Any], dict[str, Any]]:
        """Invoke an MCP tool and return (decoded_payload, trace_event)."""
        clean_args = {k: v for k, v in arguments.items() if v is not None}
        start = time.perf_counter()
        try:
            raw_result = await self.session.call_tool(tool_name, clean_args)
            payload = _extract_json_payload(raw_result)
        except Exception as exc:
            payload = {"error": True, "code": "MCP_CALL_EXCEPTION", "message": str(exc)}
        elapsed_ms = round((time.perf_counter() - start) * 1000, 1)

        is_error = bool(payload.get("error"))
        summary = self._summarize_result(tool_name, clean_args, payload)
        trace = {
            "tool": tool_name,
            "arguments": clean_args,
            "status": "error" if is_error else "ok",
            "duration_ms": elapsed_ms,
            "summary": summary,
            "error_code": payload.get("code") if is_error else None,
        }
        if self.trace_sink is not None:
            self.trace_sink.append(trace)
        return payload, trace

    @staticmethod
    def _summarize_result(tool_name: str, args: dict[str, Any], payload: dict[str, Any]) -> str:
        if payload.get("error"):
            return f"Blocked/Error ({payload.get('code', 'ERROR')}): {payload.get('message', '')}"
        if tool_name == "search_restaurants":
            cnt = payload.get("count", 0)
            city = payload.get("city") or "all cities"
            inj = payload.get("untrusted_content_sanitized_for") or []
            suffix = f" (sanitized untrusted text in {', '.join(inj)})" if inj else ""
            return f"Found {cnt} open restaurant(s) in {city}{suffix}"
        if tool_name == "get_menu":
            r = payload.get("restaurant", {})
            return (
                f"Loaded menu for {r.get('name', args.get('restaurant_id'))} "
                f"({payload.get('returned_items', 0)} safe dishes, "
                f"{payload.get('blocked_by_safety_count', 0)} blocked by safety)"
            )
        if tool_name == "add_to_cart":
            cart = payload.get("cart", {})
            return (
                f"Added {payload.get('added_quantity', 1)}× {payload.get('added_dish_name')} "
                f"({payload.get('added_dish_id')}) · Cart total ₹{cart.get('total', 0)}"
            )
        if tool_name == "view_cart":
            return f"Cart has {payload.get('item_count', 0)} item(s) · Total ₹{payload.get('total', 0)}"
        if tool_name == "preview_order":
            hv = " · >₹2,000 extra confirm required" if payload.get("requires_high_value_confirmation") else ""
            return (
                f"Generated preview {payload.get('confirmation_id')} · "
                f"Total ₹{payload.get('total', 0)} · ETA {payload.get('eta_minutes')} min{hv}"
            )
        if tool_name == "place_order":
            return f"Placed order {payload.get('order_id')} · Status {payload.get('status')}"
        if tool_name == "track_order":
            return f"Order {payload.get('order_id')} · Status {payload.get('status')}"
        if tool_name == "cancel_order":
            o = payload.get("order", {})
            return f"Cancelled order {o.get('order_id', args.get('order_id'))}"
        return "Completed"


@asynccontextmanager
async def open_mcp_client(
    env_overrides: dict[str, str] | None = None,
    trace_sink: list[dict[str, Any]] | None = None,
) -> AsyncIterator[TwiggyMCPClient]:
    """Spawn the official Twiggy Genie MCP server over stdio and yield a connected client."""
    env = dict(os.environ)
    path_parts = [str(PROJECT_ROOT)]
    vendor_dir = PROJECT_ROOT / "vendor"
    if vendor_dir.exists() and (env.get("K_SERVICE") or env.get("FIRESTORE_DATABASE_ID")):
        path_parts.append(str(vendor_dir))
    existing_pp = env.get("PYTHONPATH")
    if existing_pp:
        path_parts.append(existing_pp)
    env["PYTHONPATH"] = os.pathsep.join(path_parts)
    env["MCP_TRANSPORT"] = "stdio"
    if env_overrides:
        env.update(env_overrides)

    params = StdioServerParameters(
        command=sys.executable,
        args=[str(SERVER_SCRIPT)],
        env=env,
    )
    async with stdio_client(params) as (read_stream, write_stream):
        async with ClientSession(read_stream, write_stream) as session:
            await session.initialize()
            yield TwiggyMCPClient(session=session, trace_sink=trace_sink)
