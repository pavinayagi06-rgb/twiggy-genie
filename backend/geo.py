"""Distance and delivery ETA calculations."""

from __future__ import annotations

import math


def haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    """Compute great-circle distance between two coordinates in kilometers."""
    r = 6371.0
    phi1 = math.radians(lat1)
    phi2 = math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlambda = math.radians(lng2 - lng1)

    a = (
        math.sin(dphi / 2.0) ** 2
        + math.cos(phi1) * math.cos(phi2) * math.sin(dlambda / 2.0) ** 2
    )
    c = 2.0 * math.atan2(math.sqrt(a), math.sqrt(1.0 - a))
    return round(r * c, 2)


def estimate_travel_minutes(
    restaurant_lat: float,
    restaurant_lng: float,
    user_lat: float,
    user_lng: float,
    avg_speed_km_per_hr: float = 24.0,
) -> tuple[float, int]:
    """Return (distance_km, travel_minutes) between restaurant and user."""
    dist_km = haversine_km(restaurant_lat, restaurant_lng, user_lat, user_lng)
    # Urban courier estimate with a 4-minute dispatch/pickup floor
    travel_mins = max(4, int(math.ceil((dist_km / avg_speed_km_per_hr) * 60.0)) + 2)
    return dist_km, travel_mins


def calculate_eta_minutes(
    prep_minutes: int,
    restaurant_lat: float,
    restaurant_lng: float,
    user_lat: float,
    user_lng: float,
) -> dict[str, float | int]:
    """Calculate total ETA = prep_minutes + travel time."""
    dist_km, travel_minutes = estimate_travel_minutes(
        restaurant_lat, restaurant_lng, user_lat, user_lng
    )
    return {
        "distance_km": dist_km,
        "prep_minutes": int(prep_minutes),
        "travel_minutes": travel_minutes,
        "eta_minutes": int(prep_minutes) + travel_minutes,
    }
