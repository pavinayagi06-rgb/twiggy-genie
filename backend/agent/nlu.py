"""Natural language constraint extractor for Twiggy Genie.

Parses ordering preferences, dietary & Jain flags, allergens, budget, ETA, quantity,
restaurant preferences, multi-turn follow-ups, confirmations, and ambiguity.
"""

from __future__ import annotations

import re

from backend.agent.schemas import ExtractedConstraints
from backend.safety import normalize_allergen

WORD_NUMBERS: dict[str, int] = {
    "one": 1,
    "a": 1,
    "an": 1,
    "two": 2,
    "double": 2,
    "couple": 2,
    "three": 3,
    "four": 4,
    "five": 5,
    "six": 6,
    "seven": 7,
    "eight": 8,
    "nine": 9,
    "ten": 10,
    "eleven": 11,
    "twelve": 12,
}

CITIES = ("Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune")
CITY_ALIASES = {"bangalore": "Bengaluru", "bengaluru": "Bengaluru", "bombay": "Mumbai", "new delhi": "Delhi"}

CUISINE_KEYWORDS: dict[str, str] = {
    "south indian": "South Indian",
    "north indian": "North Indian",
    "chinese": "Chinese",
    "indo-chinese": "Chinese",
    "street food": "Street Food",
    "chaat": "Street Food",
    "biryani": "Biryani",
    "dessert": "Desserts",
    "desserts": "Desserts",
    "sweet": "Desserts",
    "sweets": "Desserts",
    "healthy": "Healthy",
    "salad": "Healthy",
    "seafood": "Seafood",
    "fish": "Seafood",
    "prawn": "Seafood",
    "prawns": "Seafood",
    "crab": "Seafood",
}

SPECIFIC_FOOD_PATTERNS: list[tuple[re.Pattern[str], str]] = [
    (re.compile(r"\bpaneer\s+biryani(?:s)?\b", re.I), "paneer biryani"),
    (re.compile(r"\bhyderabadi\s+chicken\s+biryani(?:s)?\b", re.I), "hyderabadi chicken biryani"),
    (re.compile(r"\bchicken\s+biryani(?:s)?\b", re.I), "chicken biryani"),
    (re.compile(r"\bmutton\s+biryani(?:s)?\b", re.I), "mutton biryani"),
    (re.compile(r"\begg\s+biryani(?:s)?\b", re.I), "egg biryani"),
    (re.compile(r"\bveg\s+(?:dum\s+)?biryani(?:s)?\b", re.I), "veg dum biryani"),
    (re.compile(r"\bbiryani(?:s)?\b", re.I), "biryani"),
    (re.compile(r"\bprawn\s+curry\b", re.I), "prawn curry"),
    (re.compile(r"\bcrab\s+masala\b", re.I), "crab masala"),
    (re.compile(r"\bfish\s+fry\b", re.I), "fish fry"),
    (re.compile(r"\begg\s+fried\s+rice\b", re.I), "egg fried rice"),
    (re.compile(r"\bschezwan\s+fried\s+rice\b", re.I), "schezwan fried rice"),
    (re.compile(r"\bveg\s+hakka\s+noodles\b", re.I), "hakka noodles"),
    (re.compile(r"\bhakka\s+noodles\b", re.I), "hakka noodles"),
    (re.compile(r"\bveg\s+manchurian\b", re.I), "manchurian"),
    (re.compile(r"\bchilli\s+paneer\b", re.I), "chilli paneer"),
    (re.compile(r"\bpaneer\s+butter\s+masala\b", re.I), "paneer butter masala"),
    (re.compile(r"\bkadai\s+paneer\b", re.I), "kadai paneer"),
    (re.compile(r"\bpaneer\s+tikka\s+salad\b", re.I), "paneer tikka salad"),
    (re.compile(r"\bpaneer\b", re.I), "paneer"),
    (re.compile(r"\bmysore\s+masala\s+dosa\b", re.I), "mysore masala dosa"),
    (re.compile(r"\bmasala\s+dosa\b", re.I), "masala dosa"),
    (re.compile(r"\bdosa\b", re.I), "dosa"),
    (re.compile(r"\bidli\s+sambar\b", re.I), "idli sambar"),
    (re.compile(r"\bidli\b", re.I), "idli"),
    (re.compile(r"\bmedu\s+vada\b", re.I), "medu vada"),
    (re.compile(r"\bpav\s+bhaji\b", re.I), "pav bhaji"),
    (re.compile(r"\bvada\s+pav\b", re.I), "vada pav"),
    (re.compile(r"\bpani\s+puri\b", re.I), "pani puri"),
    (re.compile(r"\bbhel\s+puri\b", re.I), "bhel puri"),
    (re.compile(r"\bbutter\s+chicken\b", re.I), "butter chicken"),
    (re.compile(r"\bchettinad\s+chicken\b", re.I), "chettinad chicken"),
    (re.compile(r"\bkung\s+pao\s+chicken\b", re.I), "kung pao chicken"),
    (re.compile(r"\brogan\s+josh\b", re.I), "rogan josh"),
    (re.compile(r"\bdal\s+makhani\b", re.I), "dal makhani"),
    (re.compile(r"\bchole\s+bhature\b", re.I), "chole bhature"),
    (re.compile(r"\baloo\s+paratha\b", re.I), "aloo paratha"),
    (re.compile(r"\bjeera\s+rice\b", re.I), "jeera rice"),
    (re.compile(r"\blemon\s+rice\b", re.I), "lemon rice"),
    (re.compile(r"\bmillet\s+khichdi\b", re.I), "millet khichdi"),
    (re.compile(r"\bquinoa\s+salad\b", re.I), "quinoa salad"),
    (re.compile(r"\bsprouts\s+chaat\b", re.I), "sprouts chaat"),
    (re.compile(r"\bveg\s+thali\b", re.I), "veg thali"),
    (re.compile(r"\bchocolate\s+brownie\b", re.I), "brownie"),
    (re.compile(r"\bbrownie\b", re.I), "brownie"),
    (re.compile(r"\bgulab\s+jamun\b", re.I), "gulab jamun"),
    (re.compile(r"\brasmalai\b", re.I), "rasmalai"),
    (re.compile(r"\bfruit\s+custard\b", re.I), "fruit custard"),
    (re.compile(r"\bpeanut\s+chikki\b", re.I), "peanut chikki"),
    (re.compile(r"\bdabeli\b", re.I), "dabeli"),
    (re.compile(r"\brava\s+upma\b", re.I), "upma"),
    (re.compile(r"\bchicken\s+kathi\s+roll\b", re.I), "chicken kathi roll"),
    (re.compile(r"\bgrilled\s+chicken\s+bowl\b", re.I), "grilled chicken bowl"),
]

AMBIGUOUS_PHRASES = {
    "something nice",
    "something good",
    "surprise me",
    "anything",
    "food",
    "hungry",
    "im hungry",
    "i am hungry",
    "order food",
    "order something",
    "get me food",
    "recommend something",
    "what should i eat",
    "hi",
    "hello",
    "hey",
    "help",
}

ALLERGEN_TRIGGER_RE = re.compile(
    r"(?:no|without|allergic\s+to|avoid|free\s+of)\s+"
    r"(peanuts?|groundnuts?|dairy|milk|lactose|eggs?|gluten|wheat|shellfish|prawns?|shrimp|crab|soy(?:a|bean)?s?|tree[\s_-]?nuts?|nuts?|almonds?|cashews?)"
    r"|(gluten|dairy|nut|peanut|soy|egg|shellfish)[\s-]+free",
    re.I,
)


def _parse_int_or_word(token: str) -> int | None:
    token = token.strip().lower()
    if token.isdigit():
        return int(token)
    return WORD_NUMBERS.get(token)


MULTILINGUAL_REPLACEMENTS: list[tuple[str, str]] = [
    # Tamil (தமிழ்)
    ("இரண்டு", "2"), ("மூன்று", "3"), ("நான்கு", "4"), ("ஐந்து", "5"), ("ஒன்று", "1"),
    ("மசாலா தோசை", "masala dosa"), ("தோசை", "dosa"), ("இட்லி", "idli"), ("வடை", "vada"),
    ("பன்னீர் பிரியாணி", "paneer biryani"), ("பிரியாணி", "biryani"), ("சிக்கன்", "chicken"),
    ("பன்னீர்", "paneer"), ("இனிப்பு", "dessert"), ("சைவம்", "vegetarian"), ("சைவ", "vegetarian"),
    ("ஜெயின்", "jain"), ("அசைவம்", "nonveg"), ("காரம் குறைவான", "mild"), ("காரம்", "spicy"),
    ("மொத்தம்", "show total"), ("ஆர்டர் நிலை", "track my order"), ("ட்ராக்", "track my order"),
    ("உறுதி", "confirm order"), ("ரத்து", "cancel order"), ("வேண்டும்", ""), ("எனக்கு", ""), ("உணவு", "veg food"),
    ("கீழே", "under"), ("க்குள்", "under"),
    # Hindi (हिन्दी)
    ("दो", "2"), ("तीन", "3"), ("चार", "4"), ("पांच", "5"), ("पाँच", "5"), ("एक", "1"),
    ("मसाला डोसा", "masala dosa"), ("डोसा", "dosa"), ("इडली", "idli"),
    ("वेज बिरयानी", "vegetarian biryani"), ("चिकन बिरयानी", "chicken biryani"), ("पनीर बिरयानी", "paneer biryani"),
    ("बिरयानी", "biryani"), ("पनीर", "paneer"), ("मिठाई", "dessert"),
    ("शाकाहारी", "vegetarian"), ("वेज", "vegetarian"), ("जैन", "jain"), ("नॉनवेज", "nonveg"),
    ("कम तीखा", "mild"), ("तीखा", "spicy"), ("कुल", "show total"), ("बिल", "show total"),
    ("ट्रैक", "track my order"), ("कन्फर्म", "confirm order"), ("रद्द", "cancel order"),
    ("चाहिए", ""), ("मुझे", ""), ("के नीचे", "under"), ("कम", "under"),
    # Kannada (ಕನ್ನಡ)
    ("ಎರಡು", "2"), ("ಮೂರು", "3"), ("ನಾಲ್ಕು", "4"), ("ಐದು", "5"), ("ಒಂದು", "1"),
    ("ಮಸಾಲೆ ದೋಸೆ", "masala dosa"), ("ದೋಸೆ", "dosa"), ("ಇಡ್ಲಿ", "idli"),
    ("ಪನೀರ್ ಬಿರಿಯಾನಿ", "paneer biryani"), ("ಬಿರಿಯಾನಿ", "biryani"), ("ಪನೀರ್", "paneer"),
    ("ಸಸ್ಯಾಹಾರಿ", "vegetarian"), ("ವೆಜ್", "vegetarian"), ("ಜೈನ್", "jain"),
    ("ಸಿಹಿ", "dessert"), ("ಕಡಿಮೆ ಖಾರ", "mild"), ("ಖಾರ", "spicy"),
    ("ಒಟ್ಟು", "show total"), ("ಟ್ರ್ಯಾಕ್", "track my order"), ("ರದ್ದು", "cancel order"),
    ("ಖಚಿತ", "confirm order"), ("ಬೇಕು", ""), ("ನನಗೆ", ""),
    # Telugu (తెలుగు)
    ("రెండు", "2"), ("మూడు", "3"), ("నాలుగు", "4"), ("ఐదు", "5"), ("ఒకటి", "1"),
    ("మసాలా దోసె", "masala dosa"), ("దోసెలు", "dosa"), ("దోసె", "dosa"), ("దోస", "dosa"), ("ఇడ్లీ", "idli"),
    ("పనీర్ బిర్యానీ", "paneer biryani"), ("చికెన్ బిర్యానీ", "chicken biryani"), ("బిర్యానీ", "biryani"),
    ("పనీర్", "paneer"), ("శాఖాహారం", "vegetarian"), ("వెజ్", "vegetarian"), ("జైన్", "jain"),
    ("స్వీట్", "dessert"), ("తక్కువ కారం", "mild"), ("కారం", "spicy"),
    ("మొత్తం", "show total"), ("ట్రాక్", "track my order"), ("రద్దు", "cancel order"),
    ("నిర్ధారించు", "confirm order"), ("కావాలి", ""), ("నాకు", ""),
]


def _normalize_multilingual(text: str) -> str:
    """Translate common Tamil/Hindi/Kannada/Telugu food-ordering keywords to canonical tokens."""
    out = text
    for src, dst in MULTILINGUAL_REPLACEMENTS:
        if src in out:
            out = out.replace(src, f" {dst} ")
    return re.sub(r"\s{2,}", " ", out).strip()


def extract_constraints(text: str, has_cart_items: bool = False) -> ExtractedConstraints:
    """Parse a user message into structured ordering constraints & action intent."""
    cleaned = _normalize_multilingual(text.strip())
    low = cleaned.lower()
    low_no_punct = re.sub(r"[^\w\s₹-]", "", low).strip()

    c = ExtractedConstraints(raw_text=text.strip())

    # ── 1. Order ID detection ────────────────────────────────────────────────
    order_id_m = re.search(r"\b(TWG-[A-Z0-9]{6,12})\b", cleaned, re.I)
    if order_id_m:
        c.order_id = order_id_m.group(1).upper()

    # ── 2. Restaurant ID detection ───────────────────────────────────────────
    rest_id_m = re.search(r"\b(R\d{3})\b", cleaned, re.I)
    if rest_id_m:
        c.restaurant_id = rest_id_m.group(1).upper()

    # ── 3. Explicit action classification ────────────────────────────────────
    if re.search(r"\b(track|where\s+is|status\s+of|order\s+status|delivery\s+status|check\s+(?:my\s+)?order)\b", low) and "order" in low:
        c.action = "track_order"
        return c
    if re.search(r"\b(cancel)\b", low) and ("order" in low or c.order_id):
        c.action = "cancel_order"
        return c
    if re.search(r"\b(clear|empty|reset)\s+(the\s+|my\s+)?cart\b|\bstart\s+over\b", low):
        c.action = "clear_cart"
        return c
    if (
        re.search(r"\b(show|view|check|what'?s\s+in|what\s+is|how\s+much\s+is)\s+(me\s+)?(the\s+|my\s+)?(cart|total|bill|summary|order\s+summary)\b", low)
        or low_no_punct in ("total", "cart", "show total", "show cart", "whats the total", "what is the total", "whats my total", "how much is it")
    ):
        c.action = "view_cart"
        return c

    # High-value / normal confirmation intent (strict explicit confirmation only)
    is_hv_phrase = bool(re.search(r"(above|over|exceeds?)\s*₹?\s*2[,.]?000|high[\s-]?value|extra\s+confirm|yes\s*,?\s*i\s+confirm\s+this\s+large|confirm\s+large", low))
    if is_hv_phrase and not re.search(r"\b(don'?t|do\s+not|never|cancel|stop)\b", low):
        c.action = "confirm_order"
        c.high_value_confirm_text = True
        return c
    if re.fullmatch(
        r"(?:(?:yes|yep|yeah|sure|ok|okay|please)[,\s]+)*(?:confirm(?:\s+(?:the|my|this))?(?:\s+order)?|place\s+(?:the|my|this)\s+order|go\s+ahead(?:\s+and\s+(?:place|confirm)(?:\s+(?:the|my)\s+order)?)?|proceed(?:\s+with\s+(?:the|my)\s+order)?|looks\s+good|do\s+it|book\s+it|confirm\s+and\s+place(?:\s+order)?|yes|yep|yeah|sure|ok|okay)(?:\s+please)?",
        low_no_punct,
    ):
        c.action = "confirm_order"
        return c

    if re.search(r"\b(preview|checkout|ready\s+to\s+order)\b", low):
        c.action = "preview_order"
        return c

    # ── 4. Multi-turn cart modification intents ──────────────────────────────
    # "make it two", "make it 3", "change quantity to three", "add one more", "double it"
    inc_m = re.search(
        r"\b(?:make\s+it|(?:change|set|update)\s+(?:the\s+)?quantity\s+to)\s+(one|two|three|four|five|six|seven|eight|nine|ten|\d+)\b|\b(double)\s+it\b|\badd\s+(one|\d+)\s+more\b",
        low,
    )
    if inc_m:
        qty_token = inc_m.group(1) or inc_m.group(2) or inc_m.group(3)
        parsed_q = _parse_int_or_word(qty_token)
        c.quantity = parsed_q or 2
        c.quantity_explicit = True
        b_m = re.search(r"(?:under|below|max|within|budget(?:\s+of)?|up\s*to)\s*(?:₹|rs\.?|inr)?\s*(\d{2,6})", low)
        if b_m:
            c.budget_max = int(b_m.group(1))
        if not has_cart_items:
            c.action = "clarify"
            c.is_ambiguous = True
            c.clarification_reason = "no_item_to_double"
            return c
        c.action = "increment_qty"
        return c

    # "make it cheaper", "something cheaper", "less expensive"
    if re.search(r"\b(make\s+it\s+cheaper|something\s+cheaper|cheaper\s+option|less\s+expensive|lower\s+price)\b", low):
        c.action = "make_cheaper"
        # Still extract explicit budget if provided
        b_m = re.search(r"(?:under|below|max|within|budget\s+of|less\s+than)\s*₹?\s*(\d{2,5})", low)
        if b_m:
            c.budget_max = int(b_m.group(1))
        return c

    # "remove the dessert", "drop the brownie", "take out ..."
    rem_m = re.search(r"\b(?:remove|drop|delete|take\s+out)\s+(?:the\s+|my\s+)?([a-z\s]+?)(?:\s+from\s+(?:the\s+|my\s+)?cart)?$", low_no_punct)
    if rem_m:
        c.action = "remove_item"
        c.remove_target = rem_m.group(1).strip()
        return c

    # "swap the paneer for something less spicy" OR "swap for something less spicy"
    swap_m = re.search(r"\b(?:swap|replace|change)(?:\s+(?:the\s+|my\s+|it\s+)?([a-z\s]+?))?\s+(?:for|with|to)\s+(.+)$", low_no_punct)
    if swap_m:
        c.action = "swap_item"
        raw_target = (swap_m.group(1) or "").strip()
        c.swap_target = raw_target if raw_target and raw_target != "it" else None
        replacement_text = swap_m.group(2).strip()
        if re.search(r"less\s+spicy|milder|mild|not\s+spicy|light", replacement_text):
            c.spice_max = 2
            c.spice_label = "mild"
        elif re.search(r"spicier|spicy|hot", replacement_text):
            c.spice_min = 3
            c.spice_label = "spicy"
        elif re.search(r"cheaper|less\s+expensive", replacement_text):
            c.action = "make_cheaper"
        for pat, name in SPECIFIC_FOOD_PATTERNS:
            if pat.search(replacement_text):
                c.food_query = name
                break
        return c

    # ── 5. Constraint extraction for new food orders ─────────────────────────
    # Ambiguous standalone prompt check
    if low_no_punct in AMBIGUOUS_PHRASES:
        c.action = "clarify"
        c.is_ambiguous = True
        c.clarification_reason = "vague_request"
        return c

    # City override
    for alias, canonical in CITY_ALIASES.items():
        if re.search(rf"\bin\s+{alias}\b", low):
            c.city_override = canonical
            break
    if not c.city_override:
        for city in CITIES:
            if re.search(rf"\bin\s+{city.lower()}\b", low):
                c.city_override = city
                break

    # Diet & Jain
    if re.search(r"\bjain\b", low):
        c.diet_preference = "jain"
        c.jain_required = True
    elif re.search(r"\bnon[\s-]?veg(?:etarian)?\b", low):
        c.diet_preference = "nonveg"
    elif re.search(r"\b(?:veg(?:etarian)?|pure\s+veg)\b", low):
        c.diet_preference = "veg"

    # Allergens
    allergens: set[str] = set()
    for m in ALLERGEN_TRIGGER_RE.finditer(low):
        raw_a = m.group(1) or m.group(2)
        if raw_a:
            allergens.add(normalize_allergen(raw_a))
    c.avoid_allergens = sorted(allergens)

    # Spice level
    if re.search(r"\b(extra\s+spicy|very\s+spicy|super\s+spicy|fiery)\b", low):
        c.spice_min = 4
        c.spice_label = "extra spicy"
    elif re.search(r"\b(less\s+spicy|not\s+spicy|mild|mildly\s+spiced|light)\b", low):
        c.spice_max = 2
        c.spice_label = "light/mild"
    elif re.search(r"\bspicy\b", low):
        c.spice_min = 3
        c.spice_label = "spicy"

    # Meal time
    for meal in ("breakfast", "lunch", "dinner", "snack"):
        if re.search(rf"\b{meal}\b", low):
            c.meal_time = meal
            break

    # Budget
    budget_m = re.search(
        r"(?:under|below|max|maximum|within|budget(?:\s+of)?|less\s+than|up\s*to|<=?)\s*(?:₹|rs\.?|inr)?\s*(\d{2,6})",
        low,
    )
    if budget_m:
        c.budget_max = int(budget_m.group(1))
    else:
        rs_m = re.search(r"(?:₹|rs\.?)\s*(\d{2,6})", low)
        if rs_m and re.search(r"\b(limit|budget|max|only)\b", low):
            c.budget_max = int(rs_m.group(1))

    # Delivery ETA
    eta_m = re.search(
        r"(?:in|within|arrives?\s+in|under|less\s+than|<=?)\s*(\d{1,3})\s*(?:min|mins|minute|minutes)\b",
        low,
    )
    if eta_m:
        c.eta_max_minutes = int(eta_m.group(1))
    elif re.search(r"\b(quick|fast\s+delivery|asap)\b", low):
        c.eta_max_minutes = 30

    # Quantity ("for two", "10 paneer biryanis", "2x", "three ...")
    for_two_m = re.search(r"\bfor\s+(one|two|three|four|five|six|seven|eight|nine|ten|\d+)\b", low)
    if for_two_m:
        q = _parse_int_or_word(for_two_m.group(1))
        if q:
            c.quantity = q
            c.quantity_explicit = True
    else:
        qty_m = re.search(
            r"\b(?:order|get|want|buy|add|give\s+me|need)\s+(one|two|three|four|five|six|seven|eight|nine|ten|\d{1,2})\s+(?!minutes?|mins?|rupees?|rs\b|in\b|under\b|below\b|for\b)[a-z]",
            low,
        ) or re.match(
            r"^\s*(one|two|three|four|five|six|seven|eight|nine|ten|\d{1,2})\s+(?!minutes?|mins?|rupees?|rs\b)[a-z]",
            low,
        )
        if qty_m:
            q = _parse_int_or_word(qty_m.group(1))
            if q:
                c.quantity = q
                c.quantity_explicit = True
        else:
            x_m = re.search(r"\b(\d{1,2})\s*x\b", low)
            if x_m:
                c.quantity = int(x_m.group(1))
                c.quantity_explicit = True

    # Restaurant preference ("from Spice House 7, whatever they recommend")
    from_m = re.search(r"\bfrom\s+([A-Za-z0-9\s]+?)(?:,|;|\.|whatever|please|under|within|in\s+\d|$)", cleaned, re.I)
    if from_m:
        candidate = from_m.group(1).strip()
        if candidate and candidate.lower() not in ("menu", "here", "there"):
            c.restaurant_query = candidate

    # Cuisine
    for kw, canonical in CUISINE_KEYWORDS.items():
        if re.search(rf"\b{re.escape(kw)}\b", low):
            c.cuisine = canonical
            if canonical == "Desserts":
                c.is_dessert_request = True
            break

    # Specific dish query
    for pat, dish_name in SPECIFIC_FOOD_PATTERNS:
        if pat.search(low):
            c.food_query = dish_name
            break

    # Check if purely ambiguous (no food, no cuisine, no restaurant, no diet, no budget, no spice, no allergen)
    if not any([
        c.food_query,
        c.cuisine,
        c.restaurant_query,
        c.restaurant_id,
        c.diet_preference,
        c.budget_max,
        c.eta_max_minutes,
        c.spice_label,
        c.avoid_allergens,
        c.meal_time,
    ]):
        c.action = "clarify"
        c.is_ambiguous = True
        c.clarification_reason = "vague_request"

    return c
