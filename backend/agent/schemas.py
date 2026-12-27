"""Typed schemas for the Twiggy Genie agent layer."""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field

AgentAction = Literal[
    "order_food",
    "search_only",
    "clarify",
    "increment_qty",
    "swap_item",
    "remove_item",
    "make_cheaper",
    "view_cart",
    "preview_order",
    "confirm_order",
    "track_order",
    "cancel_order",
    "clear_cart",
]


class ExtractedConstraints(BaseModel):
    action: AgentAction = "order_food"
    raw_text: str = ""
    food_query: str | None = None
    cuisine: str | None = None
    diet_preference: str | None = None  # "veg", "egg", "nonveg", "jain"
    jain_required: bool = False
    spice_min: int | None = None
    spice_max: int | None = None
    spice_label: str | None = None  # "spicy", "mild", "light", etc.
    avoid_allergens: list[str] = Field(default_factory=list)
    budget_max: int | None = None
    eta_max_minutes: int | None = None
    quantity: int = 1
    quantity_explicit: bool = False
    restaurant_query: str | None = None
    restaurant_id: str | None = None
    order_id: str | None = None
    swap_target: str | None = None
    remove_target: str | None = None
    city_override: str | None = None
    is_dessert_request: bool = False
    is_ambiguous: bool = False
    clarification_reason: str | None = None
    high_value_confirm_text: bool = False
    meal_time: str | None = None  # "breakfast", "lunch", "dinner", "snack"

    def merge_with_previous(self, prev: "ExtractedConstraints | None") -> "ExtractedConstraints":
        """Carry forward constraints across multi-turn follow-ups without losing safety limits."""
        if prev is None:
            return self
        merged = self.model_copy(deep=True)
        if not merged.diet_preference and prev.diet_preference:
            merged.diet_preference = prev.diet_preference
        if prev.jain_required:
            merged.jain_required = True
        merged.avoid_allergens = sorted(set(merged.avoid_allergens) | set(prev.avoid_allergens))
        if merged.budget_max is None and prev.budget_max is not None and merged.action not in ("make_cheaper",):
            merged.budget_max = prev.budget_max
        if merged.eta_max_minutes is None and prev.eta_max_minutes is not None:
            merged.eta_max_minutes = prev.eta_max_minutes
        if merged.cuisine is None and prev.cuisine is not None and merged.action in ("swap_item", "make_cheaper"):
            merged.cuisine = prev.cuisine
        return merged


class AgentTurnResult(BaseModel):
    session_id: str
    user_id: str
    mode: Literal["gemini", "policy_engine"]
    reply: str
    action: str
    constraints: dict[str, Any] = Field(default_factory=dict)
    tool_trace: list[dict[str, Any]] = Field(default_factory=list)
    restaurants: list[dict[str, Any]] = Field(default_factory=list)
    dishes: list[dict[str, Any]] = Field(default_factory=list)
    cart: dict[str, Any] | None = None
    preview: dict[str, Any] | None = None
    order: dict[str, Any] | None = None
    clarification_question: str | None = None
    refused: bool = False
    requires_confirmation: bool = False
    requires_high_value_confirmation: bool = False
    ignored_injection: bool = False
    error: str | None = None
