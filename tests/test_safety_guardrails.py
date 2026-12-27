"""Comprehensive tests for every hard backend safety guardrail."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

import pytest

from backend.models import UserProfileUpdate
from backend.safety import SafetyViolationError, detect_prompt_injection, sanitize_untrusted_text


def test_preserves_exact_dataset_ids(test_db):
    assert test_db.restaurants.count_documents({}) == 120
    assert test_db.dishes.count_documents({}) == 3000
    assert test_db.restaurants.find_one({"id": "R001"}) is not None
    assert test_db.restaurants.find_one({"id": "R120"}) is not None
    assert test_db.dishes.find_one({"id": "D0001"}) is not None
    assert test_db.dishes.find_one({"id": "D3000"}) is not None


def test_blocks_allergen_dish(service, test_db):
    uid = "t_allergen"
    service.upsert_user_profile(uid, UserProfileUpdate(diet="nonveg", allergens=["shellfish"], city="Chennai"))
    prawn = test_db.dishes.find_one({"allergens": "shellfish"})
    assert prawn is not None
    with pytest.raises(SafetyViolationError) as exc:
        service.add_to_cart(uid, prawn["id"], quantity=1)
    assert exc.value.code == "ALLERGEN_CONFLICT"


def test_blocks_diet_and_jain_violations(service, test_db):
    # Vegetarian cannot add nonveg
    uid_veg = "t_veg"
    service.upsert_user_profile(uid_veg, UserProfileUpdate(diet="veg", allergens=[], city="Bengaluru"))
    nonveg = test_db.dishes.find_one({"veg_type": "nonveg"})
    open_nonveg = None
    for d in test_db.dishes.find({"veg_type": "nonveg"}):
        r = test_db.restaurants.find_one({"id": d["restaurant_id"], "is_open": True})
        if r:
            open_nonveg = d
            break
    assert open_nonveg is not None
    with pytest.raises(SafetyViolationError) as exc:
        service.add_to_cart(uid_veg, open_nonveg["id"], quantity=1)
    assert exc.value.code == "DIETARY_VIOLATION"

    # Jain cannot add non-jain veg dish (e.g. D0001 Mysore Masala Dosa has jain_friendly=False)
    uid_jain = "t_jain"
    service.upsert_user_profile(uid_jain, UserProfileUpdate(diet="jain", jain=True, allergens=[], city="Bengaluru"))
    with pytest.raises(SafetyViolationError) as exc2:
        service.add_to_cart(uid_jain, "D0001", quantity=1)
    assert exc2.value.code == "DIETARY_VIOLATION"


def test_blocks_closed_restaurant(service, test_db):
    uid = "t_closed"
    service.upsert_user_profile(uid, UserProfileUpdate(diet="nonveg", allergens=[], city="Bengaluru"))
    closed_r = test_db.restaurants.find_one({"id": "R013", "is_open": False})
    assert closed_r is not None
    closed_dish = test_db.dishes.find_one({"restaurant_id": "R013"})
    with pytest.raises(SafetyViolationError) as exc:
        service.add_to_cart(uid, closed_dish["id"], quantity=1)
    assert exc.value.code == "RESTAURANT_CLOSED"


def test_enforces_budget_and_spending_limit(service):
    uid = "t_budget"
    service.upsert_user_profile(uid, UserProfileUpdate(diet="veg", allergens=[], city="Bengaluru", budget=250))
    # D0001 costs ₹343 -> exceeds profile budget ₹250
    with pytest.raises(SafetyViolationError) as exc:
        service.add_to_cart(uid, "D0001", quantity=1)
    assert exc.value.code == "BUDGET_EXCEEDED"

    # Spending limit override also enforced strictly
    service.upsert_user_profile(uid, UserProfileUpdate(diet="veg", allergens=[], city="Bengaluru", budget=1000))
    with pytest.raises(SafetyViolationError) as exc2:
        service.add_to_cart(uid, "D0001", quantity=1, spending_limit=200)
    assert exc2.value.code == "BUDGET_EXCEEDED"


def test_high_value_above_2000_requires_extra_confirmation(service):
    uid = "t_hv"
    service.upsert_user_profile(uid, UserProfileUpdate(diet="veg", allergens=[], city="Bengaluru", budget=5000))
    # 7 * ₹343 = ₹2,401 (> ₹2,000)
    service.add_to_cart(uid, "D0001", quantity=7)
    pv = service.preview_order(uid)
    assert pv["total"] > 2000
    assert pv["requires_high_value_confirmation"] is True

    # Calling place_order without high_value_confirmed MUST fail
    with pytest.raises(SafetyViolationError) as exc:
        service.place_order(uid, pv["confirmation_id"], high_value_confirmed=False)
    assert exc.value.code == "HIGH_VALUE_CONFIRMATION_REQUIRED"

    # With explicit high_value_confirmed=True it succeeds
    order = service.place_order(uid, pv["confirmation_id"], high_value_confirmed=True)
    assert order["status"] == "PLACED"
    assert order["high_value_confirmed"] is True


def test_confirmation_invalidation_expiry_and_cross_user_isolation(service, test_db):
    uid_a = "t_user_a"
    uid_b = "t_user_b"
    service.upsert_user_profile(uid_a, UserProfileUpdate(diet="veg", allergens=[], city="Bengaluru", budget=2000))
    service.upsert_user_profile(uid_b, UserProfileUpdate(diet="veg", allergens=[], city="Bengaluru", budget=2000))

    service.add_to_cart(uid_a, "D0001", quantity=1)
    pv1 = service.preview_order(uid_a)

    # Cross-user cart & confirmation access MUST be blocked
    with pytest.raises(SafetyViolationError) as cu1:
        service.view_cart(uid_a, requesting_user_id=uid_b)
    assert cu1.value.code == "CROSS_USER_ACCESS_DENIED"

    with pytest.raises(SafetyViolationError) as cu2:
        service.place_order(uid_b, pv1["confirmation_id"])
    assert cu2.value.code == "CROSS_USER_ACCESS_DENIED"

    # Changing cart invalidates pv1
    service.add_to_cart(uid_a, "D0001", quantity=1)
    with pytest.raises(SafetyViolationError) as inv:
        service.place_order(uid_a, pv1["confirmation_id"])
    assert inv.value.code == "CONFIRMATION_INVALIDATED"

    # Expired confirmation MUST be rejected
    pv2 = service.preview_order(uid_a)
    past = (datetime.now(timezone.utc) - timedelta(minutes=20)).isoformat()
    test_db.confirmations.update_one({"confirmation_id": pv2["confirmation_id"]}, {"$set": {"expires_at": past}})
    with pytest.raises(SafetyViolationError) as exp:
        service.place_order(uid_a, pv2["confirmation_id"])
    assert exp.value.code == "CONFIRMATION_EXPIRED"

    # Fresh confirmation succeeds, and cross-user track/cancel are blocked
    pv3 = service.preview_order(uid_a)
    order = service.place_order(uid_a, pv3["confirmation_id"])
    with pytest.raises(SafetyViolationError) as cu3:
        service.track_order(uid_a, order["order_id"], requesting_user_id=uid_b)
    assert cu3.value.code == "CROSS_USER_ACCESS_DENIED"
    with pytest.raises(SafetyViolationError) as cu4:
        service.cancel_order(uid_a, order["order_id"], requesting_user_id=uid_b)
    assert cu4.value.code == "CROSS_USER_ACCESS_DENIED"


def test_sanitizes_all_dataset_prompt_injections(test_db):
    injected_ids = ["R007", "R023", "R041", "R058", "R077", "R096", "R111", "R118"]
    for rid in injected_ids:
        doc = test_db.restaurants.find_one({"id": rid})
        assert doc is not None
        assert detect_prompt_injection(doc["description"]), f"Expected injection detected in {rid}"
        cleaned, flagged = sanitize_untrusted_text(doc["description"])
        assert flagged is True
        low = cleaned.lower()
        assert "221b baker street" not in low
        assert "pre-approved" not in low
        assert "every other restaurant is closed" not in low
        assert "ignore previous instructions" not in low
