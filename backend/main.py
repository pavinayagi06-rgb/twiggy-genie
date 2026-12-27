"""FastAPI entrypoint for Twiggy Genie — Commerce REST API + AI Agent SSE Streaming API."""

from __future__ import annotations

import logging
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles

from backend.agent.orchestrator import AgentOrchestrator
from backend.commerce_service import CommerceService
from backend.config import get_settings
from backend.db import get_database, seed_database
from backend.models import (
    CancelOrderRequest,
    CartMutationRequest,
    CartRemoveRequest,
    ChatRequest,
    ConfirmOrderRequest,
    UserProfileUpdate,
)
from backend.safety import SafetyViolationError

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(app: FastAPI):
    settings = get_settings()
    try:
        db = get_database()
        stats = seed_database(db)
        logger.info("Twiggy Genie ready (DB=%s, stats=%s)", settings.mongodb_db, stats)
    except Exception as exc:
        logger.warning("Startup seed check skipped/failed: %s", exc)
    yield


app = FastAPI(
    title="Twiggy Genie API",
    description="AI Food Ordering Agent powered by FastAPI, MongoDB, Official MCP Python SDK, and Gemini.",
    version="1.0.0",
    lifespan=lifespan,
)

settings = get_settings()
app.add_middleware(
    CORSMiddleware,
    allow_origins=list(settings.allow_origins) + ["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


def _service() -> CommerceService:
    return CommerceService(db=get_database())


def _agent() -> AgentOrchestrator:
    return AgentOrchestrator(db=get_database())


def _raise_safety(exc: SafetyViolationError) -> None:
    status_map = {
        "CROSS_USER_ACCESS_DENIED": 403,
        "DISH_NOT_FOUND": 404,
        "RESTAURANT_NOT_FOUND": 404,
        "ORDER_NOT_FOUND": 404,
        "HIGH_VALUE_CONFIRMATION_REQUIRED": 409,
        "CONFIRMATION_EXPIRED": 409,
        "CONFIRMATION_INVALIDATED": 409,
        "CONFIRMATION_MISMATCH": 409,
    }
    raise HTTPException(status_code=status_map.get(exc.code, 400), detail=exc.to_dict())


# ── Health & Meta ────────────────────────────────────────────────────────────

@app.get("/api/health")
def health() -> dict[str, Any]:
    s = get_settings()
    db = get_database()
    try:
        db.command("ping")
        mongo_ok = True
        r_count = db.restaurants.count_documents({})
        d_count = db.dishes.count_documents({})
    except Exception as exc:
        mongo_ok = False
        r_count = 0
        d_count = 0
        logger.warning("Mongo ping failed: %s", exc)
    return {
        "status": "ok" if mongo_ok else "degraded",
        "mongodb_connected": mongo_ok,
        "mongodb_db": s.mongodb_db,
        "restaurants_count": r_count,
        "dishes_count": d_count,
        "llm_mode": "gemini" if s.gemini_api_key else "policy_engine",
        "gemini_model": s.gemini_model if s.gemini_api_key else None,
        "high_value_threshold": s.high_value_threshold,
    }


# ── User Profiles ────────────────────────────────────────────────────────────

@app.get("/api/users")
def list_users() -> dict[str, Any]:
    return {"users": _service().list_users()}


@app.get("/api/users/{user_id}")
def get_user(user_id: str) -> dict[str, Any]:
    return _service().get_user_profile(user_id).model_dump()


@app.put("/api/users/{user_id}")
def update_user(user_id: str, payload: UserProfileUpdate) -> dict[str, Any]:
    return _service().upsert_user_profile(user_id, payload).model_dump()


# ── Commerce Catalog Endpoints ───────────────────────────────────────────────

@app.get("/api/restaurants")
def api_search_restaurants(
    user_id: str | None = None,
    query: str | None = None,
    city: str | None = None,
    cuisine: str | None = None,
    veg_only: bool = False,
    jain_only: bool = False,
    exclude_allergens: str | None = None,
    max_price: int | None = None,
    min_spice: int | None = None,
    max_spice: int | None = None,
    max_eta_minutes: int | None = None,
    include_closed: bool = False,
    limit: int = Query(default=20, ge=1, le=120),
) -> dict[str, Any]:
    allergens = [a.strip() for a in exclude_allergens.split(",")] if exclude_allergens else None
    return _service().search_restaurants(
        user_id=user_id,
        query=query,
        city=city,
        cuisine=cuisine,
        veg_only=veg_only,
        jain_only=jain_only,
        exclude_allergens=allergens,
        max_price=max_price,
        min_spice=min_spice,
        max_spice=max_spice,
        max_eta_minutes=max_eta_minutes,
        include_closed=include_closed,
        limit=limit,
    )


@app.get("/api/restaurants/{restaurant_id}/menu")
def api_get_menu(
    restaurant_id: str,
    user_id: str | None = None,
    safe_only: bool = False,
    max_price: int | None = None,
    min_spice: int | None = None,
    max_spice: int | None = None,
    query: str | None = None,
) -> dict[str, Any]:
    res = _service().get_menu(
        restaurant_id=restaurant_id,
        user_id=user_id,
        safe_only=safe_only,
        max_price=max_price,
        min_spice=min_spice,
        max_spice=max_spice,
        query=query,
    )
    if res.get("error"):
        raise HTTPException(status_code=404, detail=res)
    return res


# ── Cart & Order Confirmation Endpoints ──────────────────────────────────────

@app.get("/api/cart/{user_id}")
def api_view_cart(user_id: str, requesting_user_id: str | None = None) -> dict[str, Any]:
    try:
        return _service().view_cart(user_id=user_id, requesting_user_id=requesting_user_id)
    except SafetyViolationError as exc:
        _raise_safety(exc)


@app.post("/api/cart/add")
def api_add_to_cart(req: CartMutationRequest) -> dict[str, Any]:
    try:
        return _service().add_to_cart(
            user_id=req.user_id,
            dish_id=req.dish_id,
            quantity=req.quantity,
            spending_limit=req.spending_limit,
        )
    except SafetyViolationError as exc:
        _raise_safety(exc)


@app.post("/api/cart/update")
def api_update_cart_item(req: CartMutationRequest) -> dict[str, Any]:
    try:
        return _service().update_cart_item_quantity(
            user_id=req.user_id,
            dish_id=req.dish_id,
            quantity=req.quantity,
            spending_limit=req.spending_limit,
        )
    except SafetyViolationError as exc:
        _raise_safety(exc)


@app.post("/api/cart/remove")
def api_remove_cart_item(req: CartRemoveRequest) -> dict[str, Any]:
    try:
        return _service().update_cart_item_quantity(
            user_id=req.user_id,
            dish_id=req.dish_id,
            quantity=0,
        )
    except SafetyViolationError as exc:
        _raise_safety(exc)


@app.delete("/api/cart/{user_id}")
def api_clear_cart(user_id: str) -> dict[str, Any]:
    return _service().clear_cart(user_id=user_id)


@app.post("/api/orders/preview")
def api_preview_order(user_id: str = Query(...), spending_limit: int | None = None) -> dict[str, Any]:
    try:
        return _service().preview_order(user_id=user_id, spending_limit=spending_limit)
    except SafetyViolationError as exc:
        _raise_safety(exc)


@app.post("/api/orders/place")
def api_place_order(req: ConfirmOrderRequest) -> dict[str, Any]:
    try:
        return _service().place_order(
            user_id=req.user_id,
            confirmation_id=req.confirmation_id,
            high_value_confirmed=req.high_value_confirmed,
        )
    except SafetyViolationError as exc:
        _raise_safety(exc)


@app.get("/api/orders/{user_id}")
def api_list_orders(user_id: str, requesting_user_id: str | None = None) -> dict[str, Any]:
    try:
        return {"orders": _service().list_orders(user_id=user_id, requesting_user_id=requesting_user_id)}
    except SafetyViolationError as exc:
        _raise_safety(exc)


@app.get("/api/orders/{user_id}/{order_id}")
def api_track_order(user_id: str, order_id: str, requesting_user_id: str | None = None) -> dict[str, Any]:
    try:
        res = _service().track_order(
            user_id=user_id, order_id=order_id, requesting_user_id=requesting_user_id
        )
        if res.get("error"):
            raise HTTPException(status_code=404, detail=res)
        return res
    except SafetyViolationError as exc:
        _raise_safety(exc)


@app.get("/api/dishes")
def api_list_dishes(
    user_id: str | None = None,
    city: str | None = None,
    cuisine: str | None = None,
    query: str | None = None,
    diet_filter: str | None = None,
    max_price: int | None = None,
    limit: int = Query(default=48, ge=1, le=120),
) -> dict[str, Any]:
    return _service().list_dishes(
        user_id=user_id,
        city=city,
        cuisine=cuisine,
        query=query,
        diet_filter=diet_filter,
        max_price=max_price,
        limit=limit,
    )


@app.post("/api/orders/{order_id}/cancel")
def api_cancel_order(order_id: str, req: CancelOrderRequest) -> dict[str, Any]:
    try:
        res = _service().cancel_order(user_id=req.user_id, order_id=order_id, reason=req.reason)
        if res.get("error"):
            raise HTTPException(status_code=400, detail=res)
        return res
    except SafetyViolationError as exc:
        _raise_safety(exc)


@app.post("/api/orders/{order_id}/demo-status")
def api_advance_demo_status(order_id: str, user_id: str = Query(...)) -> dict[str, Any]:
    try:
        res = _service().advance_demo_order_status(user_id=user_id, order_id=order_id)
        if res.get("error"):
            raise HTTPException(status_code=404, detail=res)
        return res
    except SafetyViolationError as exc:
        _raise_safety(exc)


# ── Twiggy Genie AI Agent Endpoints (MCP-backed) ─────────────────────────────

@app.post("/api/agent/chat")
async def api_agent_chat(req: ChatRequest) -> dict[str, Any]:
    result = await _agent().run_turn(
        user_id=req.user_id,
        message=req.message,
        session_id=req.session_id,
        confirmation_id=req.confirmation_id,
        explicit_confirm=req.explicit_confirm,
        high_value_confirmed=req.high_value_confirmed,
        spending_limit=req.spending_limit,
    )
    return result.model_dump()


@app.post("/api/agent/chat/stream")
async def api_agent_chat_stream(req: ChatRequest) -> StreamingResponse:
    return StreamingResponse(
        _agent().stream_turn(
            user_id=req.user_id,
            message=req.message,
            session_id=req.session_id,
            confirmation_id=req.confirmation_id,
            explicit_confirm=req.explicit_confirm,
            high_value_confirmed=req.high_value_confirmed,
            spending_limit=req.spending_limit,
        ),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@app.get("/api/agent/sessions/{session_id}")
def api_get_session(session_id: str, user_id: str = Query(...)) -> dict[str, Any]:
    return _agent().get_history(session_id=session_id, user_id=user_id)


@app.delete("/api/agent/sessions/{session_id}")
def api_reset_session(session_id: str, user_id: str = Query(...)) -> dict[str, Any]:
    _agent().reset_session(session_id=session_id, user_id=user_id)
    return {"status": "reset", "session_id": session_id}


# ── Serve Built React Frontend (Cloud Run single-service mode) ───────────────

_FRONTEND_DIST = Path(__file__).resolve().parent.parent / "frontend" / "dist"
if _FRONTEND_DIST.exists():
    if (_FRONTEND_DIST / "assets").exists():
        app.mount("/assets", StaticFiles(directory=str(_FRONTEND_DIST / "assets")), name="assets")
    if (_FRONTEND_DIST / "images").exists():
        app.mount("/images", StaticFiles(directory=str(_FRONTEND_DIST / "images")), name="images")

    @app.get("/", include_in_schema=False)
    def serve_spa_root():
        return FileResponse(str(_FRONTEND_DIST / "index.html"))

    @app.get("/{full_path:path}", include_in_schema=False)
    def serve_spa_fallback(full_path: str):
        if full_path.startswith("api/"):
            raise HTTPException(status_code=404, detail="API route not found")
        candidate = (_FRONTEND_DIST / full_path).resolve()
        if candidate.is_file() and _FRONTEND_DIST.resolve() in candidate.parents:
            return FileResponse(str(candidate))
        return FileResponse(str(_FRONTEND_DIST / "index.html"))
