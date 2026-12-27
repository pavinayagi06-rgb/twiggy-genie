"""Typed Pydantic schemas for Twiggy Genie."""

from __future__ import annotations

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, Field

DietType = Literal["veg", "egg", "nonveg", "jain"]
VegType = Literal["veg", "egg", "nonveg"]
OrderStatus = Literal[
    "PLACED",
    "CONFIRMED",
    "PREPARING",
    "PACKED",
    "PICKED_UP",
    "OUT_FOR_DELIVERY",
    "ARRIVING_SOON",
    "DELIVERED",
    "CANCELLED",
]

ALL_ALLERGENS = ("dairy", "egg", "gluten", "peanut", "shellfish", "soy", "tree_nut")


class UserProfile(BaseModel):
    user_id: str = Field(..., min_length=1, max_length=64)
    name: str = Field(default="Guest Foodie")
    diet: DietType = Field(default="veg")
    jain: bool = Field(default=False)
    allergens: list[str] = Field(default_factory=list)
    city: str = Field(default="Bengaluru")
    budget: int | None = Field(default=None, ge=0)
    address: str = Field(default="12 MG Road, Indiranagar, Bengaluru 560038")
    lat: float = Field(default=12.9716)
    lng: float = Field(default=77.5946)

    def effective_jain(self) -> bool:
        return self.jain or self.diet == "jain"

    def normalized_allergens(self) -> list[str]:
        return sorted({a.strip().lower().replace(" ", "_").rstrip("s") for a in self.allergens if a.strip()})


class UserProfileUpdate(BaseModel):
    name: str | None = None
    diet: DietType | None = None
    jain: bool | None = None
    allergens: list[str] | None = None
    city: str | None = None
    budget: int | None = Field(default=None, ge=0)
    address: str | None = None
    lat: float | None = None
    lng: float | None = None


class Restaurant(BaseModel):
    id: str
    name: str
    city: str
    cuisine: str
    description: str
    description_untrusted_warning: bool = False
    lat: float
    lng: float
    rating: float
    open_hours: str
    is_open: bool
    price_band: int
    distance_km: float | None = None
    estimated_travel_minutes: int | None = None


class Dish(BaseModel):
    id: str
    restaurant_id: str
    name: str
    veg_type: VegType
    jain_friendly: bool
    spice_level: int = Field(..., ge=0, le=5)
    allergens: list[str] = Field(default_factory=list)
    price: int = Field(..., ge=0)
    prep_minutes: int = Field(..., ge=0)
    rating: float
    eta_minutes: int | None = None
    distance_km: float | None = None
    restaurant_name: str | None = None
    restaurant_is_open: bool | None = None
    safety_blocked_reasons: list[str] = Field(default_factory=list)


class CartItem(BaseModel):
    dish_id: str
    restaurant_id: str
    restaurant_name: str
    name: str
    veg_type: VegType
    jain_friendly: bool
    spice_level: int
    allergens: list[str] = Field(default_factory=list)
    unit_price: int
    quantity: int = Field(..., ge=1)
    line_total: int
    prep_minutes: int


class Cart(BaseModel):
    user_id: str
    restaurant_id: str | None = None
    restaurant_name: str | None = None
    items: list[CartItem] = Field(default_factory=list)
    item_count: int = 0
    subtotal: int = 0
    delivery_fee: int = 0
    tax: int = 0
    total: int = 0
    eta_minutes: int | None = None
    cart_version: int = 0
    updated_at: datetime | None = None


class OrderPreview(BaseModel):
    confirmation_id: str
    user_id: str
    cart_version: int
    restaurant_id: str
    restaurant_name: str
    items: list[CartItem]
    subtotal: int
    delivery_fee: int
    tax: int
    total: int
    eta_minutes: int
    distance_km: float
    delivery_address: str
    requires_high_value_confirmation: bool = False
    high_value_threshold: float = 2000.0
    expires_at: str
    expires_in_seconds: int
    status: str = "PENDING_CONFIRMATION"


class OrderRecord(BaseModel):
    order_id: str
    user_id: str
    restaurant_id: str
    restaurant_name: str
    items: list[CartItem]
    subtotal: int
    delivery_fee: int
    tax: int
    total: int
    eta_minutes: int
    delivery_address: str
    status: OrderStatus
    status_history: list[dict[str, Any]] = Field(default_factory=list)
    confirmation_id: str
    high_value_confirmed: bool = False
    created_at: str
    updated_at: str


class ChatRequest(BaseModel):
    user_id: str
    session_id: str | None = None
    message: str = Field(..., min_length=1, max_length=2000)
    confirmation_id: str | None = None
    high_value_confirmed: bool = False
    explicit_confirm: bool = False
    spending_limit: int | None = Field(default=None, ge=0)
    request_id: str | None = None


class ConfirmOrderRequest(BaseModel):
    user_id: str
    confirmation_id: str
    high_value_confirmed: bool = False
    session_id: str | None = None


class CartMutationRequest(BaseModel):
    user_id: str
    dish_id: str
    quantity: int = Field(default=1, ge=1, le=50)
    spending_limit: int | None = Field(default=None, ge=0)


class CartRemoveRequest(BaseModel):
    user_id: str
    dish_id: str
    quantity: int | None = Field(default=None, ge=1)


class CancelOrderRequest(BaseModel):
    user_id: str
    reason: str = Field(default="Cancelled by user")
