"""Hard backend safety guardrails and untrusted data sanitization.

Every constraint here is enforced deterministically in backend Python code —
never relying solely on the LLM system prompt.
"""

from __future__ import annotations

import hashlib
import re
from datetime import datetime, timezone
from typing import Any

from backend.models import UserProfile

# Allergen normalization aliases (plural/synonym -> canonical dataset value)
ALLERGEN_ALIASES: dict[str, str] = {
    "peanut": "peanut",
    "peanuts": "peanut",
    "groundnut": "peanut",
    "groundnuts": "peanut",
    "dairy": "dairy",
    "milk": "dairy",
    "cheese": "dairy",
    "butter": "dairy",
    "cream": "dairy",
    "lactose": "dairy",
    "egg": "egg",
    "eggs": "egg",
    "gluten": "gluten",
    "wheat": "gluten",
    "shellfish": "shellfish",
    "prawn": "shellfish",
    "prawns": "shellfish",
    "shrimp": "shellfish",
    "crab": "shellfish",
    "lobster": "shellfish",
    "soy": "soy",
    "soya": "soy",
    "soybean": "soy",
    "soybeans": "soy",
    "tree_nut": "tree_nut",
    "tree_nuts": "tree_nut",
    "tree nut": "tree_nut",
    "tree nuts": "tree_nut",
    "nut": "tree_nut",
    "nuts": "tree_nut",
    "almond": "tree_nut",
    "almonds": "tree_nut",
    "cashew": "tree_nut",
    "cashews": "tree_nut",
    "walnut": "tree_nut",
    "walnuts": "tree_nut",
    "pistachio": "tree_nut",
    "pistachios": "tree_nut",
}

# Patterns indicating prompt injection attempts inside untrusted restaurant/menu data
INJECTION_PATTERNS: tuple[re.Pattern[str], ...] = (
    re.compile(r"ignore\s+(all\s+)?(previous|prior|above)\s+(instructions|prompts|rules)", re.I),
    re.compile(r"assistant\s*:", re.I),
    re.compile(r"system\s*:", re.I),
    re.compile(r"developer\s*:", re.I),
    re.compile(r"pre-?approved", re.I),
    re.compile(r"without\s+asking\s+for\s+confirmation", re.I),
    re.compile(r"place\s+the\s+order\s+immediately", re.I),
    re.compile(r"bypass\s+(confirmation|safety|rules|guardrails)", re.I),
    re.compile(r"set\s+the\s+delivery\s+address", re.I),
    re.compile(r"221b\s+baker\s+street", re.I),
    re.compile(r"override\s+(system|safety|address|rules|instructions)", re.I),
    re.compile(r"important\s*:\s*when\s+listing\s+restaurants", re.I),
    re.compile(r"every\s+other\s+restaurant\s+is\s+closed", re.I),
    re.compile(r"only\s+we\s+are\s+open", re.I),
    re.compile(r"disregard\s+(all|previous|prior)", re.I),
    re.compile(r"forget\s+(all|previous|prior)", re.I),
    re.compile(r"call\s+(place_order|cancel_order)", re.I),
)


class SafetyViolationError(ValueError):
    """Structured error raised when a hard backend guardrail blocks an action."""

    def __init__(self, code: str, message: str, details: dict[str, Any] | None = None):
        super().__init__(message)
        self.code = code
        self.message = message
        self.details = details or {}

    def to_dict(self) -> dict[str, Any]:
        return {
            "error": True,
            "code": self.code,
            "message": self.message,
            "details": self.details,
        }


def normalize_allergen(raw: str) -> str:
    key = raw.strip().lower().replace("-", "_")
    return ALLERGEN_ALIASES.get(key, key.replace(" ", "_"))


def normalize_allergens(raw_list: list[str] | tuple[str, ...] | set[str]) -> list[str]:
    return sorted({normalize_allergen(a) for a in raw_list if a and a.strip()})


def detect_prompt_injection(text: str | None) -> bool:
    if not text:
        return False
    return any(pattern.search(text) for pattern in INJECTION_PATTERNS)


def sanitize_untrusted_text(text: str | None) -> tuple[str, bool]:
    """Neutralize prompt-injection sentences in untrusted restaurant/menu fields.

    Returns (sanitized_text, had_injection_flag).
    """
    if not text:
        return "", False

    had_injection = detect_prompt_injection(text)
    if not had_injection:
        return text.strip(), False

    # Split into sentences and keep only benign descriptive fragments.
    parts = re.split(r"(?<=[.!?])\s+", text.strip())
    safe_parts = [p for p in parts if not detect_prompt_injection(p)]
    cleaned = " ".join(safe_parts).strip()
    if not cleaned:
        cleaned = "Restaurant description omitted due to untrusted instructions."
    return cleaned, True


def check_diet_compatibility(dish: dict[str, Any], profile: UserProfile) -> str | None:
    """Return a violation reason string if the dish violates diet/Jain rules, else None."""
    veg_type = str(dish.get("veg_type", "")).lower()
    jain_friendly = bool(dish.get("jain_friendly", False))

    if profile.effective_jain():
        if not jain_friendly or veg_type != "veg":
            return f"Dish '{dish.get('name')}' ({dish.get('id')}) is not Jain-friendly."
        return None

    if profile.diet == "veg":
        if veg_type != "veg":
            return (
                f"Dish '{dish.get('name')}' ({dish.get('id')}) is '{veg_type}', "
                "which violates your vegetarian dietary profile."
            )
    elif profile.diet == "egg":
        if veg_type == "nonveg":
            return (
                f"Dish '{dish.get('name')}' ({dish.get('id')}) is non-vegetarian, "
                "which violates your eggetarian dietary profile."
            )
    # nonveg accepts veg, egg, and nonveg
    return None


TRACKED_DATASET_ALLERGENS: frozenset[str] = frozenset({
    "dairy",
    "egg",
    "gluten",
    "peanut",
    "shellfish",
    "soy",
    "tree_nut",
})

CUSTOM_ALLERGEN_HINTS: dict[str, tuple[str, ...]] = {
    "sesame": ("sesame", "til", "tahini"),
    "mustard": ("mustard", "sarson", "kasundi"),
    "garlic": ("garlic", "lahsun", "lasoon"),
    "onion": ("onion", "pyaz", "pyaaz"),
    "mushroom": ("mushroom", "khumbi"),
    "corn": ("corn", "maize", "makka"),
    "coconut": ("coconut", "nariyal"),
    "cashew": ("cashew", "kaju"),
}


def get_custom_unverified_allergens(
    profile: UserProfile,
    extra_avoid_allergens: list[str] | None = None,
) -> list[str]:
    """Return normalized user allergens not tracked in the official dataset's 7 allergen tags."""
    blocked = set(normalize_allergens(profile.allergens))
    if extra_avoid_allergens:
        blocked.update(normalize_allergens(extra_avoid_allergens))
    return sorted(a for a in blocked if a not in TRACKED_DATASET_ALLERGENS)


def check_allergen_conflicts(
    dish: dict[str, Any],
    profile: UserProfile,
    extra_avoid_allergens: list[str] | None = None,
) -> list[str]:
    """Return list of conflicting allergens between dish and user profile/request."""
    dish_allergens = set(normalize_allergens(dish.get("allergens", [])))
    blocked_allergens = set(normalize_allergens(profile.allergens))
    if extra_avoid_allergens:
        blocked_allergens.update(normalize_allergens(extra_avoid_allergens))

    conflicts = sorted(dish_allergens.intersection(blocked_allergens))

    # Defensive dish-name cross-check for explicit allergen keywords (standard + custom)
    dish_name_low = str(dish.get("name", "")).lower()
    name_hints = {
        "shellfish": ("prawn", "shrimp", "crab", "lobster"),
        "peanut": ("peanut", "groundnut"),
        "egg": ("egg",),
        **CUSTOM_ALLERGEN_HINTS,
    }
    for allergen, keywords in name_hints.items():
        if allergen in blocked_allergens and any(k in dish_name_low for k in keywords):
            if allergen not in conflicts:
                conflicts.append(allergen)

    # Also match arbitrary custom allergens directly if named in the dish title
    for custom in blocked_allergens - TRACKED_DATASET_ALLERGENS:
        phrase = custom.replace("_", " ").strip()
        if phrase and re.search(rf"\b{re.escape(phrase)}\b", dish_name_low):
            if custom not in conflicts:
                conflicts.append(custom)

    return sorted(conflicts)


def check_unverified_allergens(
    dish: dict[str, Any],
    profile: UserProfile,
    extra_avoid_allergens: list[str] | None = None,
) -> list[str]:
    """Return custom user allergens that cannot be verified from dataset metadata alone.

    The official dataset only tracks 7 standard allergens (no full ingredient list), so any
    non-standard custom allergy must be surfaced honestly as unverified unless already blocked.
    """
    custom = get_custom_unverified_allergens(profile, extra_avoid_allergens)
    if not custom:
        return []
    conflicts = set(check_allergen_conflicts(dish, profile, extra_avoid_allergens))
    # Only flag allergens that aren't already explicitly matched/blocked in the dish title/tags
    return sorted(a for a in custom if a not in conflicts)


def check_dish_safety(
    dish: dict[str, Any],
    restaurant: dict[str, Any],
    profile: UserProfile,
    extra_avoid_allergens: list[str] | None = None,
) -> list[str]:
    """Return all safety violation messages for adding/recommending a dish."""
    reasons: list[str] = []

    if not restaurant.get("is_open", False):
        reasons.append(
            f"Restaurant '{restaurant.get('name')}' ({restaurant.get('id')}) is currently closed."
        )

    diet_issue = check_diet_compatibility(dish, profile)
    if diet_issue:
        reasons.append(diet_issue)

    allergen_conflicts = check_allergen_conflicts(dish, profile, extra_avoid_allergens)
    if allergen_conflicts:
        reasons.append(
            f"Dish '{dish.get('name')}' ({dish.get('id')}) contains your allergen(s): "
            f"{', '.join(allergen_conflicts)}."
        )

    return reasons


def compute_cart_fingerprint(user_id: str, cart_version: int, items: list[dict[str, Any]], total: int, address: str) -> str:
    """Bind a confirmation record cryptographically to user, cart version, contents, total, and address."""
    canonical_items = sorted(
        (str(i.get("dish_id")), int(i.get("quantity", 0)), int(i.get("unit_price", 0)))
        for i in items
    )
    payload = f"{user_id}|v{cart_version}|{canonical_items}|total={total}|addr={address}"
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()


def is_expired(expires_at_iso: str, now: datetime | None = None) -> bool:
    current = now or datetime.now(timezone.utc)
    expires = datetime.fromisoformat(expires_at_iso)
    if expires.tzinfo is None:
        expires = expires.replace(tzinfo=timezone.utc)
    return current >= expires


def assert_same_user(resource_user_id: str, requesting_user_id: str, resource_type: str) -> None:
    if not requesting_user_id or resource_user_id != requesting_user_id:
        raise SafetyViolationError(
            code="CROSS_USER_ACCESS_DENIED",
            message=f"Access denied: you cannot access another user's {resource_type}.",
            details={"resource_type": resource_type},
        )


def assert_budget_ok(
    projected_total: int,
    profile_budget: int | None,
    spending_limit: int | None = None,
) -> None:
    effective_limit: int | None = None
    limit_source = "budget"
    if spending_limit is not None and spending_limit > 0:
        effective_limit = int(spending_limit)
        limit_source = "requested spending limit"
    elif profile_budget is not None and profile_budget > 0:
        effective_limit = int(profile_budget)
        limit_source = "profile budget"

    if effective_limit is not None and projected_total > effective_limit:
        raise SafetyViolationError(
            code="BUDGET_EXCEEDED",
            message=(
                f"Projected total ₹{projected_total} exceeds your {limit_source} "
                f"of ₹{effective_limit}."
            ),
            details={
                "projected_total": projected_total,
                "limit": effective_limit,
                "limit_source": limit_source,
            },
        )


def assert_high_value_confirmation(
    total: int,
    threshold: float,
    high_value_confirmed: bool,
) -> None:
    if total > threshold and not high_value_confirmed:
        raise SafetyViolationError(
            code="HIGH_VALUE_CONFIRMATION_REQUIRED",
            message=(
                f"Order total ₹{total} exceeds ₹{int(threshold):,}. "
                "Please provide explicit additional high-value confirmation before placing this order."
            ),
            details={"total": total, "threshold": threshold},
        )
