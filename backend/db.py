"""MongoDB connection, indexes, and official dataset seeder."""

from __future__ import annotations

import json
import logging
import os
from pathlib import Path
from typing import Any

from pymongo import ASCENDING, MongoClient
from pymongo.database import Database

from backend.config import get_settings

logger = logging.getLogger(__name__)

_client: MongoClient | None = None
_db_cache: dict[str, Any] = {}


def get_mongo_client(uri: str | None = None) -> MongoClient:
    global _client
    target_uri = uri or get_settings().mongodb_uri
    if _client is None:
        _client = MongoClient(target_uri, serverSelectionTimeoutMS=5000)
    return _client


def get_database(db_name: str | None = None, uri: str | None = None) -> Any:
    settings = get_settings()
    fs_db_id = os.getenv("FIRESTORE_DATABASE_ID")
    if fs_db_id and db_name is None and uri is None:
        cache_key = f"firestore:{fs_db_id}"
        if cache_key not in _db_cache:
            from backend.firestore_store import FirestoreDatabase

            project_id = os.getenv("GOOGLE_CLOUD_PROJECT") or os.getenv("GCP_PROJECT")
            _db_cache[cache_key] = FirestoreDatabase(
                project_id=project_id,
                database_id=fs_db_id,
                dataset_dir=settings.dataset_dir,
            )
        return _db_cache[cache_key]

    name = db_name or settings.mongodb_db
    client = get_mongo_client(uri or settings.mongodb_uri)
    if name not in _db_cache:
        _db_cache[name] = client[name]
    return _db_cache[name]


def reset_client_cache() -> None:
    global _client
    if _client is not None:
        try:
            _client.close()
        except Exception:
            pass
    _client = None
    _db_cache.clear()


def ensure_indexes(db: Database) -> None:
    db.restaurants.create_index([("id", ASCENDING)], unique=True)
    db.restaurants.create_index([("city", ASCENDING), ("cuisine", ASCENDING), ("is_open", ASCENDING)])
    db.dishes.create_index([("id", ASCENDING)], unique=True)
    db.dishes.create_index([("restaurant_id", ASCENDING)])
    db.dishes.create_index([("veg_type", ASCENDING), ("jain_friendly", ASCENDING), ("price", ASCENDING)])
    db.users.create_index([("user_id", ASCENDING)], unique=True)
    db.carts.create_index([("user_id", ASCENDING)], unique=True)
    db.confirmations.create_index([("confirmation_id", ASCENDING)], unique=True)
    db.confirmations.create_index([("user_id", ASCENDING), ("status", ASCENDING)])
    db.orders.create_index([("order_id", ASCENDING)], unique=True)
    db.orders.create_index([("user_id", ASCENDING), ("created_at", ASCENDING)])
    db.agent_conversations.create_index([("session_id", ASCENDING)], unique=True)
    db.agent_conversations.create_index([("user_id", ASCENDING)])


DEFAULT_DEMO_USERS: list[dict[str, Any]] = [
    {
        "user_id": "u_aarav",
        "name": "Aarav (Veg, No Peanut)",
        "diet": "veg",
        "jain": False,
        "allergens": ["peanut"],
        "city": "Bengaluru",
        "budget": 500,
        "address": "12 MG Road, Indiranagar, Bengaluru 560038",
        "lat": 12.9716,
        "lng": 77.5946,
    },
    {
        "user_id": "u_meera",
        "name": "Meera (Jain, Gluten-free)",
        "diet": "jain",
        "jain": True,
        "allergens": ["gluten"],
        "city": "Delhi",
        "budget": 600,
        "address": "18 Connaught Place, New Delhi 110001",
        "lat": 28.6139,
        "lng": 77.2090,
    },
    {
        "user_id": "u_rohan",
        "name": "Rohan (Non-veg, No Shellfish)",
        "diet": "nonveg",
        "jain": False,
        "allergens": ["shellfish"],
        "city": "Chennai",
        "budget": 800,
        "address": "25 Khader Nawaz Khan Rd, Nungambakkam, Chennai 600006",
        "lat": 13.0827,
        "lng": 80.2707,
    },
    {
        "user_id": "u_priya",
        "name": "Priya (Veg, No Dairy)",
        "diet": "veg",
        "jain": False,
        "allergens": ["dairy"],
        "city": "Mumbai",
        "budget": 450,
        "address": "44 Linking Road, Bandra West, Mumbai 400050",
        "lat": 19.0760,
        "lng": 72.8777,
    },
    {
        "user_id": "u_kabir",
        "name": "Kabir (Non-veg, No Peanut)",
        "diet": "nonveg",
        "jain": False,
        "allergens": ["peanut"],
        "city": "Hyderabad",
        "budget": 2500,
        "address": "90 Road No. 12, Banjara Hills, Hyderabad 500034",
        "lat": 17.3850,
        "lng": 78.4867,
    },
    {
        "user_id": "u_ananya",
        "name": "Ananya (Veg, Office Budget ₹400)",
        "diet": "veg",
        "jain": False,
        "allergens": [],
        "city": "Pune",
        "budget": 400,
        "address": "7 Koregaon Park, Lane 6, Pune 411001",
        "lat": 18.5204,
        "lng": 73.8567,
    },
]


def seed_database(
    db: Database | None = None,
    dataset_dir: Path | None = None,
    force: bool = False,
) -> dict[str, int]:
    """Seed MongoDB from the official restaurants.json & dishes.json preserving exact IDs."""
    settings = get_settings()
    target_db = db if db is not None else get_database()
    data_dir = dataset_dir or settings.dataset_dir

    ensure_indexes(target_db)

    r_path = data_dir / "restaurants.json"
    d_path = data_dir / "dishes.json"
    if not r_path.exists() or not d_path.exists():
        raise FileNotFoundError(
            f"Official dataset not found at {data_dir}. Expected restaurants.json and dishes.json."
        )

    existing_r = target_db.restaurants.count_documents({})
    existing_d = target_db.dishes.count_documents({})

    restaurants_seeded = 0
    dishes_seeded = 0

    if force or existing_r != 120:
        restaurants = json.loads(r_path.read_text(encoding="utf-8"))
        for r in restaurants:
            # Preserve exact R001-R120 IDs and raw dataset fields
            target_db.restaurants.replace_one({"id": r["id"]}, r, upsert=True)
        restaurants_seeded = len(restaurants)
        logger.info("Seeded %d restaurants into %s", restaurants_seeded, target_db.name)

    if force or existing_d != 3000:
        dishes = json.loads(d_path.read_text(encoding="utf-8"))
        for d in dishes:
            # Preserve exact D0001-D3000 IDs and raw dataset fields
            target_db.dishes.replace_one({"id": d["id"]}, d, upsert=True)
        dishes_seeded = len(dishes)
        logger.info("Seeded %d dishes into %s", dishes_seeded, target_db.name)

    users_seeded = 0
    for u in DEFAULT_DEMO_USERS:
        res = target_db.users.update_one({"user_id": u["user_id"]}, {"$setOnInsert": u}, upsert=True)
        if res.upserted_id is not None:
            users_seeded += 1

    return {
        "restaurants_total": target_db.restaurants.count_documents({}),
        "dishes_total": target_db.dishes.count_documents({}),
        "restaurants_seeded": restaurants_seeded,
        "dishes_seeded": dishes_seeded,
        "users_seeded": users_seeded,
    }
