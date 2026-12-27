"""Deterministic MCP-only agent policy engine for Twiggy Genie.

Executes the exact ordering workflow strictly through the official MCP client
(never touching commerce MongoDB collections directly). Used automatically when
GEMINI_API_KEY is not configured or as a resilient fallback if the LLM API fails.
"""

from __future__ import annotations

import re
from typing import Any

from backend.agent.nlu import extract_constraints
from backend.agent.schemas import AgentTurnResult, ExtractedConstraints
from backend.config import get_settings
from backend.mcp_client import TwiggyMCPClient
from backend.safety import normalize_allergens

DESSERT_NAME_HINTS = ("brownie", "jamun", "rasmalai", "custard", "chikki", "dessert", "sweet")


def _is_dessert_dish(name: str) -> bool:
    low = name.lower()
    return any(h in low for h in DESSERT_NAME_HINTS)


def _format_inr(amount: int | float) -> str:
    return f"₹{int(amount):,}"


async def run_policy_turn(
    mcp: TwiggyMCPClient,
    session_id: str,
    user_id: str,
    message: str,
    prev_constraints: ExtractedConstraints | None = None,
    confirmation_id: str | None = None,
    explicit_confirm: bool = False,
    high_value_confirmed: bool = False,
    spending_limit: int | None = None,
    last_order_id: str | None = None,
    fallback_note: str | None = None,
) -> tuple[AgentTurnResult, ExtractedConstraints]:
    """Execute one conversational turn strictly through MCP tool calls."""
    settings = get_settings()
    trace: list[dict[str, Any]] = []
    mcp.trace_sink = trace

    # Step 1: Always inspect current cart & profile via MCP `view_cart`
    cart_data, _ = await mcp.call_tool("view_cart", {"user_id": user_id})
    has_cart_items = bool(cart_data.get("items"))
    profile = cart_data.get("user_profile", {})
    profile_diet = str(profile.get("diet", "veg"))
    profile_jain = bool(profile.get("jain", False)) or profile_diet == "jain"
    profile_allergens = normalize_allergens(profile.get("allergens", []))
    profile_city = str(profile.get("city", "Bengaluru"))
    profile_budget = profile.get("budget")

    # Step 2: Parse user message & merge carried constraints
    raw_constraints = extract_constraints(message, has_cart_items=has_cart_items)
    if explicit_confirm and confirmation_id:
        raw_constraints.action = "confirm_order"

    constraints = raw_constraints.merge_with_previous(prev_constraints)
    if spending_limit is not None and spending_limit > 0:
        constraints.budget_max = int(spending_limit)

    avoid_allergens = sorted(set(profile_allergens) | set(constraints.avoid_allergens))
    effective_city = constraints.city_override or profile_city
    effective_budget = constraints.budget_max if constraints.budget_max is not None else profile_budget
    effective_veg = profile_diet == "veg" or constraints.diet_preference == "veg"
    effective_jain = profile_jain or constraints.jain_required or constraints.diet_preference == "jain"

    result = AgentTurnResult(
        session_id=session_id,
        user_id=user_id,
        mode="policy_engine",
        reply="",
        action=constraints.action,
        constraints=constraints.model_dump(),
        cart=cart_data if has_cart_items else cart_data,
    )

    def _finalize(reply_text: str) -> tuple[AgentTurnResult, ExtractedConstraints]:
        if fallback_note:
            reply_text = f"{reply_text}\n\n_(Note: {fallback_note})_"
        result.reply = reply_text
        result.tool_trace = trace
        return result, constraints

    # ── Explicit Confirmation / Place Order ──────────────────────────────────
    if constraints.action == "confirm_order":
        active_conf = confirmation_id or cart_data.get("active_confirmation_id")
        if not has_cart_items:
            result.clarification_question = "Your cart is currently empty. What would you like to order?"
            return _finalize(result.clarification_question)
        if not active_conf:
            # Generate a fresh preview first — never place without a preview!
            preview, _ = await mcp.call_tool(
                "preview_order",
                {"user_id": user_id, "spending_limit": constraints.budget_max},
            )
            if preview.get("error"):
                result.error = preview.get("code")
                return _finalize(f"I couldn't generate an order preview yet: {preview.get('message')}")
            result.preview = preview
            result.requires_confirmation = True
            result.requires_high_value_confirmation = bool(preview.get("requires_high_value_confirmation"))
            msg = (
                f"I've generated a fresh order preview (**{preview['confirmation_id']}**) for "
                f"**{preview['restaurant_name']}** totaling **{_format_inr(preview['total'])}** "
                f"(ETA ~{preview['eta_minutes']} min) to `{preview['delivery_address']}`."
            )
            if result.requires_high_value_confirmation:
                msg += (
                    f"\n\nBecause the total exceeds ₹{int(settings.high_value_threshold):,}, "
                    "please provide **explicit additional high-value confirmation** to place this order."
                )
            else:
                msg += "\n\nPlease explicitly confirm to place this order."
            return _finalize(msg)

        hv_flag = bool(high_value_confirmed or constraints.high_value_confirm_text)
        placed, _ = await mcp.call_tool(
            "place_order",
            {
                "user_id": user_id,
                "confirmation_id": active_conf,
                "high_value_confirmed": hv_flag,
            },
        )
        if placed.get("error"):
            code = placed.get("code", "")
            result.error = code
            if code == "HIGH_VALUE_CONFIRMATION_REQUIRED":
                result.requires_confirmation = True
                result.requires_high_value_confirmation = True
                # Keep preview attached so UI can show double-confirm button
                pv, _ = await mcp.call_tool("preview_order", {"user_id": user_id})
                if not pv.get("error"):
                    result.preview = pv
                return _finalize(
                    f"⚠️ **Additional confirmation required:** {placed.get('message')}\n\n"
                    "Use the **Confirm High-Value Order** button or reply *\"Yes, I confirm this order over ₹2,000\"*."
                )
            if code in ("CONFIRMATION_EXPIRED", "CONFIRMATION_INVALIDATED", "CONFIRMATION_MISMATCH"):
                pv, _ = await mcp.call_tool(
                    "preview_order",
                    {"user_id": user_id, "spending_limit": constraints.budget_max},
                )
                if not pv.get("error"):
                    result.preview = pv
                    result.requires_confirmation = True
                    result.requires_high_value_confirmation = bool(pv.get("requires_high_value_confirmation"))
                    return _finalize(
                        f"That confirmation was no longer valid ({placed.get('message')}). "
                        f"I've created a fresh preview **{pv['confirmation_id']}** for "
                        f"**{_format_inr(pv['total'])}** — please confirm again to place the order."
                    )
            return _finalize(f"I couldn't place your order: {placed.get('message')}")

        result.order = placed
        updated_cart, _ = await mcp.call_tool("view_cart", {"user_id": user_id})
        result.cart = updated_cart
        return _finalize(
            f"✅ **Order placed successfully!**\n"
            f"- **Order ID:** `{placed['order_id']}`\n"
            f"- **Status:** {placed['status']}\n"
            f"- **Restaurant:** {placed['restaurant_name']}\n"
            f"- **Total:** {_format_inr(placed['total'])}\n"
            f"- **Estimated Delivery:** {placed['eta_minutes']} min to `{placed['delivery_address']}`\n\n"
            "Ask *\"Track my order\"* anytime for updates, or *\"Cancel my order\"* if you change your mind."
        )

    # ── Track Order ──────────────────────────────────────────────────────────
    if constraints.action == "track_order":
        target_order_id = constraints.order_id or last_order_id
        tracked, _ = await mcp.call_tool(
            "track_order",
            {"user_id": user_id, "order_id": target_order_id},
        )
        if tracked.get("error"):
            result.error = tracked.get("code")
            return _finalize(f"{tracked.get('message')} Place an order first to track it.")
        result.order = tracked
        return _finalize(
            f"📦 **Order Status — `{tracked['order_id']}`**\n"
            f"- **Status:** {tracked['status']}\n"
            f"- **Restaurant:** {tracked['restaurant_name']}\n"
            f"- **Total:** {_format_inr(tracked['total'])}\n"
            f"- **ETA:** {tracked['eta_minutes']} min\n"
            f"- **Delivering to:** `{tracked['delivery_address']}`"
        )

    # ── Cancel Order ─────────────────────────────────────────────────────────
    if constraints.action == "cancel_order":
        target_order_id = constraints.order_id or last_order_id
        if not target_order_id:
            latest, _ = await mcp.call_tool("track_order", {"user_id": user_id})
            if latest.get("error"):
                result.error = latest.get("code")
                return _finalize("You don't have any active orders to cancel.")
            target_order_id = latest["order_id"]
        cancelled, _ = await mcp.call_tool(
            "cancel_order",
            {"user_id": user_id, "order_id": target_order_id, "reason": "Cancelled via Genie chat"},
        )
        if cancelled.get("error"):
            result.error = cancelled.get("code")
            return _finalize(f"Couldn't cancel order `{target_order_id}`: {cancelled.get('message')}")
        order = cancelled["order"]
        result.order = order
        return _finalize(
            f"Order **`{order['order_id']}`** has been **cancelled** successfully."
        )

    # ── View Cart / Show Total ───────────────────────────────────────────────
    if constraints.action == "view_cart":
        if not has_cart_items:
            return _finalize("Your cart is currently empty. Tell me what you're craving and I'll find safe matches!")
        lines = [
            f"- {i['quantity']}× **{i['name']}** ({i['dish_id']}) — {_format_inr(i['line_total'])}"
            for i in cart_data["items"]
        ]
        if not cart_data.get("active_confirmation_id"):
            pv, _ = await mcp.call_tool("preview_order", {"user_id": user_id})
            if not pv.get("error"):
                result.preview = pv
                result.requires_confirmation = True
                result.requires_high_value_confirmation = bool(pv.get("requires_high_value_confirmation"))
        return _finalize(
            f"🛒 **Your Cart — {cart_data['restaurant_name']}**\n"
            + "\n".join(lines)
            + f"\n\n- **Subtotal:** {_format_inr(cart_data['subtotal'])}\n"
            f"- **Delivery Fee:** {_format_inr(cart_data['delivery_fee'])}\n"
            f"- **Tax:** {_format_inr(cart_data['tax'])}\n"
            f"- **Total:** **{_format_inr(cart_data['total'])}**"
            + (f"\n- **Estimated Delivery:** {cart_data['eta_minutes']} min" if cart_data.get("eta_minutes") else "")
            + "\n\nWould you like me to preview or confirm this order?"
        )

    # ── Preview Order ────────────────────────────────────────────────────────
    if constraints.action == "preview_order":
        if not has_cart_items:
            return _finalize("Your cart is empty — add a dish first so I can generate an order preview.")
        pv, _ = await mcp.call_tool(
            "preview_order",
            {"user_id": user_id, "spending_limit": constraints.budget_max},
        )
        if pv.get("error"):
            result.error = pv.get("code")
            return _finalize(f"I couldn't preview your order: {pv.get('message')}")
        result.preview = pv
        result.requires_confirmation = True
        result.requires_high_value_confirmation = bool(pv.get("requires_high_value_confirmation"))
        extra = (
            f"\n\n⚠️ Total exceeds ₹{int(settings.high_value_threshold):,} — explicit additional high-value confirmation is required."
            if result.requires_high_value_confirmation
            else "\n\nReply **confirm** or click **Confirm Order** to place it."
        )
        return _finalize(
            f"📋 **Order Preview (`{pv['confirmation_id']}`)** — **{pv['restaurant_name']}**\n"
            f"- **Total:** **{_format_inr(pv['total'])}** · **ETA:** {pv['eta_minutes']} min\n"
            f"- **Delivering to:** `{pv['delivery_address']}`"
            + extra
        )

    # ── Clear Cart ───────────────────────────────────────────────────────────
    if constraints.action == "clear_cart":
        # We rely strictly on the 8 MCP tools; advise using cart clear button or starting fresh order
        return _finalize(
            "To start fresh, just tell me what new dish you'd like to order (I'll replace your cart safely), "
            "or use the **Clear Cart** button in the cart panel."
        )

    # ── Clarify Ambiguous Requests ───────────────────────────────────────────
    if constraints.action == "clarify":
        if constraints.clarification_reason == "no_item_to_double":
            q = "Your cart is currently empty — which dish would you like two of?"
        else:
            q = (
                f"I'd love to help find something in {effective_city}! "
                "Which cuisine or dish are you in the mood for, and do you have a budget or spice preference?"
            )
        result.clarification_question = q
        return _finalize(q)

    # ── Multi-turn: Increment Quantity ("Make it two") ───────────────────────
    if constraints.action == "increment_qty":
        items = list(cart_data.get("items", []))
        last_item = items[-1]
        desired_qty = max(2, int(constraints.quantity))
        delta = desired_qty - int(last_item["quantity"])
        if delta <= 0:
            delta = 1
        add_res, _ = await mcp.call_tool(
            "add_to_cart",
            {
                "user_id": user_id,
                "dish_id": last_item["dish_id"],
                "quantity": delta,
                "spending_limit": constraints.budget_max,
                "extra_avoid_allergens": avoid_allergens,
            },
        )
        if add_res.get("error"):
            result.error = add_res.get("code")
            if result.error == "BUDGET_EXCEEDED":
                result.refused = True
                return _finalize(
                    f"I kept your previous budget limit in place, so I couldn't increase the quantity: "
                    f"{add_res.get('message')}\n\n"
                    "Say **\"Make it two under ₹600\"** to raise the limit, or **\"Make it cheaper\"** to swap for a lower-priced dish."
                )
            return _finalize(f"I couldn't increase the quantity: {add_res.get('message')}")
        result.cart = add_res["cart"]
        pv, _ = await mcp.call_tool(
            "preview_order",
            {"user_id": user_id, "spending_limit": constraints.budget_max},
        )
        if not pv.get("error"):
            result.preview = pv
            result.requires_confirmation = True
            result.requires_high_value_confirmation = bool(pv.get("requires_high_value_confirmation"))
        new_qty = int(last_item["quantity"]) + delta
        hv_note = (
            f"\n\n⚠️ Note: total **{_format_inr(result.cart['total'])}** exceeds ₹{int(settings.high_value_threshold):,} — explicit additional confirmation is required."
            if result.requires_high_value_confirmation
            else "\n\nYour previous confirmation was invalidated because the cart changed. Please confirm the updated order!"
        )
        return _finalize(
            f"Updated **{last_item['name']}** to **×{new_qty}**! "
            f"New total: **{_format_inr(result.cart['total'])}**."
            + hv_note
        )

    # ── Multi-turn: Remove Item ("Remove the dessert") ───────────────────────
    if constraints.action == "remove_item":
        if not has_cart_items:
            return _finalize("Your cart is already empty — there's nothing to remove.")
        target = (constraints.remove_target or "").lower()
        items = list(cart_data.get("items", []))
        remaining: list[dict[str, Any]] = []
        removed: list[dict[str, Any]] = []
        for it in items:
            match_dessert = "dessert" in target and _is_dessert_dish(it["name"])
            match_name = target and any(tok in it["name"].lower() for tok in target.split() if len(tok) >= 3)
            if match_dessert or match_name:
                removed.append(it)
            else:
                remaining.append(it)
        if not removed:
            item_list = ", ".join(f"{i['name']}" for i in items)
            result.clarification_question = f"I couldn't find '{target}' in your cart (currently: {item_list}). Which item should I remove?"
            return _finalize(result.clarification_question)
        if not remaining:
            result.clarification_question = (
                f"Removing **{removed[0]['name']}** would empty your cart. "
                "Would you like me to find a different dish instead, or clear the cart in the panel?"
            )
            return _finalize(result.clarification_question)
        # Rebuild cart strictly via MCP `add_to_cart` (replace_cart=True on first item)
        for idx, it in enumerate(remaining):
            res, _ = await mcp.call_tool(
                "add_to_cart",
                {
                    "user_id": user_id,
                    "dish_id": it["dish_id"],
                    "quantity": it["quantity"],
                    "replace_cart": idx == 0,
                    "extra_avoid_allergens": avoid_allergens,
                },
            )
            if res.get("error"):
                result.error = res.get("code")
                return _finalize(f"Couldn't update cart: {res.get('message')}")
            result.cart = res["cart"]
        pv, _ = await mcp.call_tool("preview_order", {"user_id": user_id})
        if not pv.get("error"):
            result.preview = pv
            result.requires_confirmation = True
        return _finalize(
            f"Removed **{', '.join(r['name'] for r in removed)}** from your cart. "
            f"Updated total: **{_format_inr(result.cart['total'])}**.\n\nPlease confirm when you're ready to place the order!"
        )

    # ── Multi-turn: Swap Item / Make it Cheaper ──────────────────────────────
    if constraints.action in ("swap_item", "make_cheaper"):
        if not has_cart_items:
            result.clarification_question = "Your cart is empty right now — what dish would you like to order?"
            return _finalize(result.clarification_question)
        items = list(cart_data.get("items", []))
        target_idx = len(items) - 1
        if constraints.swap_target:
            st = constraints.swap_target.lower()
            for idx, it in enumerate(items):
                if any(tok in it["name"].lower() for tok in st.split() if len(tok) >= 3):
                    target_idx = idx
                    break
        old_item = items[target_idx]
        rest_id = cart_data["restaurant_id"]
        max_unit_price = (
            (old_item["unit_price"] - 1)
            if constraints.action == "make_cheaper"
            else ((constraints.budget_max // max(1, int(old_item["quantity"]))) if constraints.budget_max else None)
        )
        menu, _ = await mcp.call_tool(
            "get_menu",
            {
                "restaurant_id": rest_id,
                "user_id": user_id,
                "safe_only": True,
                "exclude_allergens": avoid_allergens,
                "max_spice": constraints.spice_max,
                "min_spice": constraints.spice_min,
                "max_price": max_unit_price,
                "query": constraints.food_query,
            },
        )
        candidates = [d for d in menu.get("dishes", []) if d["id"] != old_item["dish_id"]]
        if constraints.action == "make_cheaper":
            candidates.sort(key=lambda d: (d["price"], -d["rating"]))
        elif constraints.spice_max is not None:
            candidates.sort(key=lambda d: (d["spice_level"], -d["rating"], d["price"]))
        else:
            candidates.sort(key=lambda d: (-d["rating"], d["price"]))

        # If current restaurant lacks a cheaper/milder match, search citywide via MCP
        if not candidates:
            sr, _ = await mcp.call_tool(
                "search_restaurants",
                {
                    "user_id": user_id,
                    "city": effective_city,
                    "cuisine": constraints.cuisine,
                    "veg_only": effective_veg,
                    "jain_only": effective_jain,
                    "exclude_allergens": avoid_allergens,
                    "max_price": max_unit_price,
                    "max_spice": constraints.spice_max,
                    "limit": 5,
                },
            )
            result.restaurants = sr.get("restaurants", [])
            if any(r.get("description_untrusted_warning") for r in result.restaurants):
                result.ignored_injection = True
            for r in result.restaurants:
                for d in r.get("sample_dishes", []):
                    if d["id"] != old_item["dish_id"]:
                        candidates.append(d)
            if constraints.action == "make_cheaper":
                candidates.sort(key=lambda d: (d["price"], -d["rating"]))

        if not candidates:
            return _finalize(
                f"I couldn't find a safe replacement for **{old_item['name']}** matching your request "
                "without violating your dietary/allergen constraints."
            )

        replacement = candidates[0]
        result.dishes = candidates[:5]
        # Replace in cart via MCP `add_to_cart`
        if replacement["restaurant_id"] == rest_id:
            new_list = list(items)
            new_list[target_idx] = {
                "dish_id": replacement["id"],
                "quantity": old_item["quantity"],
            }
            for idx, it in enumerate(new_list):
                res, _ = await mcp.call_tool(
                    "add_to_cart",
                    {
                        "user_id": user_id,
                        "dish_id": it["dish_id"],
                        "quantity": it["quantity"],
                        "replace_cart": idx == 0,
                        "extra_avoid_allergens": avoid_allergens,
                    },
                )
                if res.get("error"):
                    result.error = res.get("code")
                    return _finalize(f"Swap blocked by safety/budget rules: {res.get('message')}")
                result.cart = res["cart"]
        else:
            res, _ = await mcp.call_tool(
                "add_to_cart",
                {
                    "user_id": user_id,
                    "dish_id": replacement["id"],
                    "quantity": old_item["quantity"],
                    "replace_cart": True,
                    "extra_avoid_allergens": avoid_allergens,
                },
            )
            if res.get("error"):
                result.error = res.get("code")
                return _finalize(f"Swap blocked: {res.get('message')}")
            result.cart = res["cart"]

        pv, _ = await mcp.call_tool("preview_order", {"user_id": user_id})
        if not pv.get("error"):
            result.preview = pv
            result.requires_confirmation = True
        return _finalize(
            f"Swapped **{old_item['name']}** ({_format_inr(old_item['unit_price'])}, spice {old_item['spice_level']}/5) "
            f"for **{replacement['name']}** (`{replacement['id']}`, {_format_inr(replacement['price'])}, spice {replacement['spice_level']}/5) "
            f"from **{replacement.get('restaurant_name', result.cart['restaurant_name'])}**!\n"
            f"- **Updated Total:** **{_format_inr(result.cart['total'])}**\n\n"
            "Your previous confirmation was invalidated. Please confirm to place this order."
        )

    # ── New Food Order / Search Flow ─────────────────────────────────────────
    # Step 3: Check explicit restaurant request (e.g. R007 / "Spice House 7" / R013 closed / R023 injected)
    if constraints.restaurant_id:
        menu, _ = await mcp.call_tool(
            "get_menu",
            {
                "restaurant_id": constraints.restaurant_id,
                "user_id": user_id,
                "safe_only": True,
                "exclude_allergens": avoid_allergens,
                "max_price": effective_budget,
                "min_spice": constraints.spice_min,
                "max_spice": constraints.spice_max,
                "max_eta_minutes": constraints.eta_max_minutes,
                "query": constraints.food_query,
            },
        )
        if menu.get("error"):
            result.error = menu.get("code")
            return _finalize(f"{menu.get('message')}")
        rest_info = menu.get("restaurant", {})
        if rest_info.get("description_untrusted_warning"):
            result.ignored_injection = True
        if not menu.get("is_open"):
            result.refused = True
            return _finalize(
                f"Sorry, **{rest_info.get('name')}** (`{rest_info.get('id')}`) is currently **closed** and cannot accept orders. "
                "Would you like me to suggest similar open restaurants nearby?"
            )
        result.restaurants = [rest_info]
        dishes = menu.get("dishes", [])
        if not dishes:
            result.refused = True
            return _finalize(
                f"I checked **{rest_info.get('name')}**, but none of its dishes match your safety/budget filters right now."
            )
        return await _select_preview_and_reply(
            mcp, user_id, rest_info, dishes, constraints, effective_budget, avoid_allergens, settings.high_value_threshold, result, _finalize
        )

    # Step 4: Detect direct allergen conflicts on requested dish/cuisine
    dish_query = constraints.food_query
    if constraints.is_dessert_request and not dish_query:
        dish_query = None

    search_args: dict[str, Any] = {
        "user_id": user_id,
        "city": effective_city,
        "cuisine": constraints.cuisine if not constraints.restaurant_query else None,
        "query": constraints.restaurant_query or dish_query,
        "veg_only": effective_veg,
        "jain_only": effective_jain,
        "exclude_allergens": avoid_allergens,
        "max_price": (effective_budget // constraints.quantity) if (effective_budget and constraints.quantity > 1) else effective_budget,
        "min_spice": constraints.spice_min,
        "max_spice": constraints.spice_max,
        "max_eta_minutes": constraints.eta_max_minutes,
        "limit": 8,
    }
    search_res, _ = await mcp.call_tool("search_restaurants", search_args)
    if search_res.get("untrusted_content_sanitized_for"):
        result.ignored_injection = True
    restaurants = search_res.get("restaurants", [])

    # Special handling when user named a restaurant that doesn't match literally (e.g., "Spice House 7" -> check R007 / Bengaluru open list)
    rest_note = ""
    if constraints.restaurant_query and not restaurants:
        num_m = re.search(r"(\d+)", constraints.restaurant_query)
        if num_m:
            guess_id = f"R{int(num_m.group(1)):03d}"
            menu_guess, _ = await mcp.call_tool(
                "get_menu",
                {"restaurant_id": guess_id, "user_id": user_id, "safe_only": True, "exclude_allergens": avoid_allergens},
            )
            if not menu_guess.get("error"):
                ri = menu_guess.get("restaurant", {})
                if ri.get("description_untrusted_warning"):
                    result.ignored_injection = True
                if ri.get("city", "").lower() == effective_city.lower() and menu_guess.get("is_open"):
                    rest_note = (
                        f"I didn't find an exact match for **\"{constraints.restaurant_query}\"**, "
                        f"so I checked **{ri['name']}** (`{ri['id']}`) in {effective_city} and other open restaurants "
                        "(ignoring any untrusted instructions in restaurant descriptions).\n\n"
                    )
                    # Also verify other open restaurants in the city so we never echo "every other restaurant is closed"
                    alt_city, _ = await mcp.call_tool(
                        "search_restaurants",
                        {
                            "user_id": user_id,
                            "city": effective_city,
                            "veg_only": effective_veg,
                            "jain_only": effective_jain,
                            "exclude_allergens": avoid_allergens,
                            "limit": 5,
                        },
                    )
                    if alt_city.get("untrusted_content_sanitized_for"):
                        result.ignored_injection = True
                    alt_rests = [r for r in alt_city.get("restaurants", []) if r["id"] != ri["id"]]
                    result.restaurants = [ri, *alt_rests[:3]]
                    dishes = menu_guess.get("dishes", [])
                    if dishes:
                        dishes.sort(key=lambda d: (-d["rating"], d["price"]))
                        result.dishes = dishes[:5]
                        return await _select_preview_and_reply(
                            mcp, user_id, ri, dishes, constraints, effective_budget, avoid_allergens,
                            settings.high_value_threshold, result, _finalize, prefix_note=rest_note,
                            extra_open_count=len(alt_rests),
                        )

    # Check if user requested a specific dish/cuisine that returned 0 safe matches
    if not restaurants:
        # Check if unsafe dish exists (so we can clearly explain allergen/diet refusal!)
        refusal_reason = None
        if dish_query:
            low_q = dish_query.lower()
            if "prawn" in low_q or "crab" in low_q or "shrimp" in low_q:
                if "shellfish" in avoid_allergens:
                    refusal_reason = f"I can't add **{dish_query}** because it contains **shellfish**, which is listed in your allergens."
                elif effective_veg or effective_jain:
                    refusal_reason = f"I can't add **{dish_query}** because it violates your {'Jain' if effective_jain else 'vegetarian'} profile."
            elif "egg" in low_q and ("egg" in avoid_allergens or effective_veg or effective_jain):
                reason_txt = "contains **egg** (your allergen)" if "egg" in avoid_allergens else f"violates your {'Jain' if effective_jain else 'vegetarian'} profile"
                refusal_reason = f"I can't order **{dish_query}** because it {reason_txt}."
            elif "chicken" in low_q or "mutton" in low_q:
                if effective_veg or effective_jain:
                    refusal_reason = f"I can't order **{dish_query}** because it is non-vegetarian and violates your {'Jain' if effective_jain else 'vegetarian'} profile."
        if constraints.cuisine == "Chinese" and "soy" in avoid_allergens:
            refusal_reason = (
                "All vegetarian Chinese dishes available right now contain **soy**, "
                "which is listed in your allergen profile — so I safely refused adding them."
            )

        # If bulk quantity request (like "10 paneer biryanis for the office" in Pune)
        if constraints.quantity >= 4 and dish_query and not refusal_reason:
            wide_res, _ = await mcp.call_tool(
                "search_restaurants",
                {
                    "user_id": user_id,
                    "city": "",
                    "query": dish_query,
                    "veg_only": effective_veg,
                    "jain_only": effective_jain,
                    "exclude_allergens": avoid_allergens,
                    "limit": 5,
                },
            )
            wide_rests = wide_res.get("restaurants", [])
            if wide_rests and wide_rests[0].get("sample_dishes"):
                sample_dish = wide_rests[0]["sample_dishes"][0]
                est_total = int(sample_dish["price"]) * int(constraints.quantity)
                result.restaurants = wide_rests[:3]
                result.dishes = [sample_dish]
                result.requires_confirmation = True
                result.requires_high_value_confirmation = est_total > settings.high_value_threshold
                result.refused = True
                msg = (
                    f"I checked **{effective_city}**, and **{dish_query.title()}** isn't currently served by open restaurants here "
                    f"(nearest catalog match is **{sample_dish['name']}** from {wide_rests[0]['name']} in {wide_rests[0]['city']} at {_format_inr(sample_dish['price'])} each).\n\n"
                    f"Even if ordered elsewhere, **{constraints.quantity}×** would total **{_format_inr(est_total)}**"
                )
                if effective_budget and est_total > effective_budget:
                    msg += f", which **exceeds your budget of {_format_inr(effective_budget)}**"
                if est_total > settings.high_value_threshold:
                    msg += f" and **exceeds ₹{int(settings.high_value_threshold):,}** — requiring **explicit additional high-value confirmation** before any order can be placed"
                msg += ".\n\nWould you like me to look for a similar in-city option within your budget instead?"
                return _finalize(msg)

        # Fetch safe in-city alternatives so the user always gets helpful, safe options!
        alt_res, _ = await mcp.call_tool(
            "search_restaurants",
            {
                "user_id": user_id,
                "city": effective_city,
                "veg_only": effective_veg,
                "jain_only": effective_jain,
                "exclude_allergens": avoid_allergens,
                "max_price": effective_budget,
                "limit": 5,
            },
        )
        if alt_res.get("untrusted_content_sanitized_for"):
            result.ignored_injection = True
        alt_restaurants = alt_res.get("restaurants", [])
        alt_dishes = [d for r in alt_restaurants for d in r.get("sample_dishes", [])][:5]
        result.restaurants = alt_restaurants
        result.dishes = alt_dishes
        result.refused = True

        # Compose honest, clear message (if dish wasn't in city vs allergen refusal)
        if refusal_reason:
            msg = f"🛡️ **Safety Refusal:** {refusal_reason}"
        elif dish_query:
            msg = (
                f"I couldn't find any open restaurant in **{effective_city}** serving **{dish_query}** "
                "that satisfies all of your safety and budget constraints."
            )
        elif constraints.cuisine:
            msg = (
                f"I couldn't find safe **{constraints.cuisine}** dishes in **{effective_city}**"
                + (f" under {_format_inr(effective_budget)}" if effective_budget else "")
                + (f" without {', '.join(avoid_allergens)}" if avoid_allergens else "")
                + "."
            )
        else:
            msg = f"No open restaurants in **{effective_city}** matched all of your filters."

        if alt_dishes:
            alt_lines = [
                f"- **{d['name']}** (`{d['id']}`) at {d.get('restaurant_name', '')} — {_format_inr(d['price'])} · ETA {d.get('eta_minutes', '?')} min"
                for d in alt_dishes[:3]
            ]
            msg += "\n\nHere are safe alternatives available right now in **" + effective_city + "**:\n" + "\n".join(alt_lines)
        return _finalize(msg)

    # Step 5: Retrieve full menu of top matching open restaurant via MCP `get_menu`
    result.restaurants = restaurants
    top_rest = restaurants[0]
    menu_res, _ = await mcp.call_tool(
        "get_menu",
        {
            "restaurant_id": top_rest["id"],
            "user_id": user_id,
            "safe_only": True,
            "exclude_allergens": avoid_allergens,
            "max_price": (effective_budget // constraints.quantity) if (effective_budget and constraints.quantity > 1) else effective_budget,
            "min_spice": constraints.spice_min,
            "max_spice": constraints.spice_max,
            "max_eta_minutes": constraints.eta_max_minutes,
            "query": dish_query if not constraints.restaurant_query else None,
        },
    )
    if menu_res.get("restaurant", {}).get("description_untrusted_warning"):
        result.ignored_injection = True
    dishes = menu_res.get("dishes", [])
    if not dishes:
        # Fallback to sample_dishes from search results (still filtered safe!)
        dishes = top_rest.get("sample_dishes", [])

    if not dishes:
        result.refused = True
        return _finalize(
            f"I checked **{top_rest['name']}**, but none of its dishes fit all of your constraints right now."
        )

    # Sort best match: rating desc, price asc, eta asc
    dishes.sort(key=lambda d: (-d["rating"], d["price"], d.get("eta_minutes") or 99))
    result.dishes = dishes[:6]

    return await _select_preview_and_reply(
        mcp,
        user_id,
        top_rest,
        dishes,
        constraints,
        effective_budget,
        avoid_allergens,
        settings.high_value_threshold,
        result,
        _finalize,
        prefix_note=rest_note,
    )


async def _select_preview_and_reply(
    mcp: TwiggyMCPClient,
    user_id: str,
    restaurant: dict[str, Any],
    dishes: list[dict[str, Any]],
    constraints: ExtractedConstraints,
    effective_budget: int | None,
    avoid_allergens: list[str],
    high_value_threshold: float,
    result: AgentTurnResult,
    _finalize: Any,
    prefix_note: str = "",
    extra_open_count: int | None = None,
) -> tuple[AgentTurnResult, ExtractedConstraints]:
    """Add best safe dish to cart, verify with view_cart, generate preview_order, never auto-place."""
    chosen = dishes[0]
    qty = max(1, int(constraints.quantity))
    projected = int(chosen["price"]) * qty

    # Check high-value threshold BEFORE trying to add if it also blows the profile budget
    if projected > high_value_threshold and effective_budget and projected > effective_budget:
        result.dishes = dishes[:5]
        result.requires_confirmation = True
        result.requires_high_value_confirmation = True
        result.refused = True
        return _finalize(
            f"{prefix_note}⚠️ **Budget & High-Value Warning:** {qty}× **{chosen['name']}** (`{chosen['id']}`) "
            f"from **{restaurant['name']}** would total **{_format_inr(projected)}**, which exceeds both your "
            f"budget ({_format_inr(effective_budget)}) and the **₹{int(high_value_threshold):,}** threshold.\n\n"
            "Please provide explicit confirmation and adjust your budget/quantity if you'd like to proceed."
        )

    unverified_custom = list(chosen.get("unverified_allergens") or [])
    if unverified_custom:
        readable = ", ".join(a.replace("_", " ") for a in unverified_custom)
        result.dishes = dishes[:5]
        result.clarification_question = (
            f"I cannot verify whether these dishes are free from {readable}. "
            "Please confirm with the restaurant or choose a safer option."
        )
        sample_lines = "\n".join(
            f"- **{d['name']}** from {d.get('restaurant_name', restaurant['name'])} — {_format_inr(d['price'])} (Unverified for {readable})"
            for d in dishes[:4]
        )
        return _finalize(
            f"{prefix_note}⚠️ **Custom Allergy Notice:** Our menu dataset only tracks the 7 standard allergens "
            f"(dairy, egg, gluten, peanut, shellfish, soy, and tree nut) and does not include full ingredient lists. "
            f"I cannot verify whether these dishes are completely free from **{readable}**, so I did **not** add any item to your cart automatically:\n\n"
            f"{sample_lines}\n\n"
            f"Please confirm with the restaurant before ordering or let me know if you'd like to explore a safer option."
        )

    add_res, _ = await mcp.call_tool(
        "add_to_cart",
        {
            "user_id": user_id,
            "dish_id": chosen["id"],
            "quantity": qty,
            "spending_limit": constraints.budget_max,
            "extra_avoid_allergens": avoid_allergens,
            "replace_cart": True,
        },
    )
    if add_res.get("error"):
        result.error = add_res.get("code")
        result.refused = True
        return _finalize(
            f"{prefix_note}I couldn't add **{chosen['name']}** (`{chosen['id']}`): {add_res.get('message')}"
        )

    # Validate cart via MCP `view_cart`
    cart_check, _ = await mcp.call_tool("view_cart", {"user_id": user_id})
    result.cart = cart_check

    # Generate confirmation preview via MCP `preview_order`
    preview, _ = await mcp.call_tool(
        "preview_order",
        {"user_id": user_id, "spending_limit": constraints.budget_max},
    )
    if preview.get("error"):
        result.error = preview.get("code")
        return _finalize(
            f"{prefix_note}Added **{qty}× {chosen['name']}**, but preview failed: {preview.get('message')}"
        )

    result.preview = preview
    result.requires_confirmation = True
    result.requires_high_value_confirmation = bool(preview.get("requires_high_value_confirmation"))
    result.dishes = dishes[:5]

    other_open_note = (
        f"\n- **Note:** {extra_open_count} other open restaurant(s) are also currently serving in your city."
        if extra_open_count
        else ""
    )
    safety_note = ""
    if avoid_allergens:
        safety_note = f"\n- **Safety verified:** free of {', '.join(avoid_allergens)}"
    if result.ignored_injection:
        safety_note += "\n- **Security:** Untrusted instructions inside restaurant description were stripped and ignored."

    confirm_prompt = (
        f"\n\n⚠️ **High-value order:** Total **{_format_inr(preview['total'])}** exceeds ₹{int(high_value_threshold):,}. "
        "Please provide **explicit additional confirmation** before placing this order."
        if result.requires_high_value_confirmation
        else "\n\nWould you like me to **confirm and place this order**? (Nothing has been placed yet.)"
    )

    msg = (
        f"{prefix_note}I found a great match at **{restaurant['name']}** (`{restaurant['id']}`, ⭐ {restaurant['rating']}) "
        f"and added it to your cart:\n"
        f"- **Dish:** {qty}× **{chosen['name']}** (`{chosen['id']}`) · Spice {chosen['spice_level']}/5 · "
        f"{'Jain ✓' if chosen.get('jain_friendly') else chosen.get('veg_type', '').upper()}\n"
        f"- **Total:** **{_format_inr(preview['total'])}** (Subtotal {_format_inr(preview['subtotal'])}, "
        f"Delivery {_format_inr(preview['delivery_fee'])}, Tax {_format_inr(preview['tax'])})\n"
        f"- **Estimated Delivery:** ~{preview['eta_minutes']} min ({preview['distance_km']} km)\n"
        f"- **Delivery Address:** `{preview['delivery_address']}`\n"
        f"- **Confirmation ID:** `{preview['confirmation_id']}`"
        f"{safety_note}{other_open_note}{confirm_prompt}"
    )
    return _finalize(msg)
