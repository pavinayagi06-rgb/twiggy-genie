"""Unified Twiggy Genie orchestrator managing conversation state & SSE streaming.

Conversation history & extracted constraints live in the dedicated `agent_conversations`
collection. ALL commerce operations (restaurants, menus, carts, previews, orders,
tracking, cancellations) flow strictly through the official MCP Python SDK stdio server.
"""

from __future__ import annotations

import asyncio
import json
import logging
import uuid
from datetime import datetime, timezone
from typing import Any, AsyncIterator

from pymongo.database import Database

from backend.agent.gemini_client import run_gemini_turn
from backend.agent.policy_engine import run_policy_turn
from backend.agent.schemas import AgentTurnResult, ExtractedConstraints
from backend.config import get_settings
from backend.db import get_database
from backend.mcp_client import open_mcp_client

logger = logging.getLogger(__name__)


def _utc_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _sse(event: str, data: dict[str, Any]) -> str:
    return f"event: {event}\ndata: {json.dumps(data, ensure_ascii=False, default=str)}\n\n"


class AgentOrchestrator:
    """Coordinates conversation memory, MCP client lifecycle, and Gemini/policy execution."""

    def __init__(self, db: Database | None = None):
        self._db = db

    @property
    def db(self) -> Database:
        if self._db is None:
            self._db = get_database()
        return self._db

    def _load_session(self, session_id: str, user_id: str) -> dict[str, Any]:
        doc = self.db.agent_conversations.find_one({"session_id": session_id}, {"_id": 0})
        if doc:
            # Enforce cross-user session isolation
            if doc.get("user_id") != user_id:
                new_id = f"ses_{uuid.uuid4().hex[:10]}"
                return {
                    "session_id": new_id,
                    "user_id": user_id,
                    "messages": [],
                    "last_constraints": None,
                    "last_order_id": None,
                    "updated_at": _utc_iso(),
                }
            return doc
        return {
            "session_id": session_id,
            "user_id": user_id,
            "messages": [],
            "last_constraints": None,
            "last_order_id": None,
            "updated_at": _utc_iso(),
        }

    def _save_session(
        self,
        session: dict[str, Any],
        user_message: str,
        result: AgentTurnResult,
        constraints: ExtractedConstraints,
    ) -> None:
        msgs = list(session.get("messages", []))
        msgs.append({"role": "user", "content": user_message, "timestamp": _utc_iso()})
        msgs.append(
            {
                "role": "assistant",
                "content": result.reply,
                "timestamp": _utc_iso(),
                "mode": result.mode,
                "tool_trace": result.tool_trace,
                "restaurants": result.restaurants,
                "dishes": result.dishes,
                "preview": result.preview,
                "order": result.order,
                "requires_confirmation": result.requires_confirmation,
                "requires_high_value_confirmation": result.requires_high_value_confirmation,
                "ignored_injection": result.ignored_injection,
                "refused": result.refused,
            }
        )
        # Keep last 40 messages per session
        msgs = msgs[-40:]
        last_order_id = result.order["order_id"] if result.order and result.order.get("order_id") else session.get("last_order_id")
        updated = {
            "session_id": session["session_id"],
            "user_id": session["user_id"],
            "messages": msgs,
            "last_constraints": constraints.model_dump(),
            "last_order_id": last_order_id,
            "updated_at": _utc_iso(),
        }
        self.db.agent_conversations.replace_one(
            {"session_id": session["session_id"]}, updated, upsert=True
        )

    def get_history(self, session_id: str, user_id: str) -> dict[str, Any]:
        doc = self.db.agent_conversations.find_one(
            {"session_id": session_id, "user_id": user_id}, {"_id": 0}
        )
        return doc or {"session_id": session_id, "user_id": user_id, "messages": []}

    def reset_session(self, session_id: str, user_id: str) -> None:
        self.db.agent_conversations.delete_one({"session_id": session_id, "user_id": user_id})

    async def run_turn(
        self,
        user_id: str,
        message: str,
        session_id: str | None = None,
        confirmation_id: str | None = None,
        explicit_confirm: bool = False,
        high_value_confirmed: bool = False,
        spending_limit: int | None = None,
        mcp_env_overrides: dict[str, str] | None = None,
    ) -> AgentTurnResult:
        sid = session_id or f"ses_{user_id}_{uuid.uuid4().hex[:6]}"
        session = self._load_session(sid, user_id)
        sid = session["session_id"]

        prev_constraints = (
            ExtractedConstraints(**session["last_constraints"])
            if session.get("last_constraints")
            else None
        )
        settings = get_settings()
        env_overrides = dict(mcp_env_overrides or {})
        env_overrides.setdefault("MONGODB_URI", settings.mongodb_uri)
        env_overrides.setdefault("MONGODB_DB", settings.mongodb_db)

        async with open_mcp_client(env_overrides=env_overrides) as mcp:
            fallback_note: str | None = None
            if settings.gemini_api_key:
                try:
                    result, constraints = await run_gemini_turn(
                        mcp=mcp,
                        session_id=sid,
                        user_id=user_id,
                        message=message,
                        history=session.get("messages", []),
                        prev_constraints=prev_constraints,
                        confirmation_id=confirmation_id,
                        explicit_confirm=explicit_confirm,
                        high_value_confirmed=high_value_confirmed,
                        spending_limit=spending_limit,
                    )
                except Exception as exc:
                    logger.warning("Gemini turn failed, falling back to policy engine: %s", exc)
                    fallback_note = f"Switched to deterministic MCP policy engine ({type(exc).__name__})"
                    result, constraints = await run_policy_turn(
                        mcp=mcp,
                        session_id=sid,
                        user_id=user_id,
                        message=message,
                        prev_constraints=prev_constraints,
                        confirmation_id=confirmation_id,
                        explicit_confirm=explicit_confirm,
                        high_value_confirmed=high_value_confirmed,
                        spending_limit=spending_limit,
                        last_order_id=session.get("last_order_id"),
                        fallback_note=fallback_note,
                    )
            else:
                result, constraints = await run_policy_turn(
                    mcp=mcp,
                    session_id=sid,
                    user_id=user_id,
                    message=message,
                    prev_constraints=prev_constraints,
                    confirmation_id=confirmation_id,
                    explicit_confirm=explicit_confirm,
                    high_value_confirmed=high_value_confirmed,
                    spending_limit=spending_limit,
                    last_order_id=session.get("last_order_id"),
                )

        self._save_session(session, message, result, constraints)
        return result

    async def stream_turn(
        self,
        user_id: str,
        message: str,
        session_id: str | None = None,
        confirmation_id: str | None = None,
        explicit_confirm: bool = False,
        high_value_confirmed: bool = False,
        spending_limit: int | None = None,
    ) -> AsyncIterator[str]:
        """Yield Server-Sent Events (SSE) for live tool traces, structured cards, and streamed reply."""
        sid = session_id or f"ses_{user_id}_{uuid.uuid4().hex[:6]}"
        yield _sse("status", {"stage": "thinking", "message": "Understanding your request & checking MCP tools...", "session_id": sid})

        try:
            result = await self.run_turn(
                user_id=user_id,
                message=message,
                session_id=sid,
                confirmation_id=confirmation_id,
                explicit_confirm=explicit_confirm,
                high_value_confirmed=high_value_confirmed,
                spending_limit=spending_limit,
            )
        except Exception as exc:
            yield _sse("error", {"message": f"Agent error: {exc}"})
            yield _sse("done", {"session_id": sid})
            return

        # Emit each MCP tool execution trace event in order
        for ev in result.tool_trace:
            yield _sse("tool_call", ev)
            await asyncio.sleep(0.02)

        # Emit structured cards for frontend panels
        if result.restaurants:
            yield _sse("restaurants", {"restaurants": result.restaurants})
        if result.dishes:
            yield _sse("dishes", {"dishes": result.dishes})
        if result.cart is not None:
            yield _sse("cart", {"cart": result.cart})
        if result.preview is not None:
            yield _sse("preview", {"preview": result.preview})
        if result.order is not None:
            yield _sse("order", {"order": result.order})

        # Stream assistant reply smoothly in chunks
        words = result.reply.split(" ")
        chunk_size = 5
        for i in range(0, len(words), chunk_size):
            piece = " ".join(words[i : i + chunk_size])
            if i + chunk_size < len(words):
                piece += " "
            yield _sse("token", {"text": piece})
            await asyncio.sleep(0.015)

        yield _sse("done", result.model_dump())
