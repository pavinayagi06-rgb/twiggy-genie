"""Environment configuration for Twiggy Genie."""

from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path

from dotenv import load_dotenv

PROJECT_ROOT = Path(__file__).resolve().parent.parent
WORKSPACE_ROOT = PROJECT_ROOT.parent

# Load .env from project root if present
load_dotenv(PROJECT_ROOT / ".env")


def _resolve_dataset_dir() -> Path:
    env_dir = os.getenv("DATASET_DIR")
    if env_dir:
        return Path(env_dir).expanduser().resolve()
    upload_dir = WORKSPACE_ROOT / "upload"
    if (upload_dir / "restaurants.json").exists():
        return upload_dir
    if (WORKSPACE_ROOT / "restaurants.json").exists():
        return WORKSPACE_ROOT
    return PROJECT_ROOT / "data"


@dataclass(frozen=True)
class Settings:
    mongodb_uri: str = field(
        default_factory=lambda: os.getenv("MONGODB_URI", "mongodb://127.0.0.1:27017")
    )
    mongodb_db: str = field(
        default_factory=lambda: os.getenv("MONGODB_DB", "twiggy_genie")
    )
    dataset_dir: Path = field(default_factory=_resolve_dataset_dir)

    gemini_api_key: str | None = field(
        default_factory=lambda: os.getenv("GEMINI_API_KEY") or None
    )
    gemini_model: str = field(
        default_factory=lambda: os.getenv("GEMINI_MODEL", "gemini-2.5-flash")
    )

    confirmation_ttl_seconds: int = field(
        default_factory=lambda: int(os.getenv("CONFIRMATION_TTL_SECONDS", "600"))
    )
    high_value_threshold: float = field(
        default_factory=lambda: float(os.getenv("HIGH_VALUE_THRESHOLD", "2000"))
    )
    delivery_fee: int = field(
        default_factory=lambda: int(os.getenv("DELIVERY_FEE", "0"))
    )
    tax_rate: float = field(
        default_factory=lambda: float(os.getenv("TAX_RATE", "0.0"))
    )
    allow_origins: tuple[str, ...] = field(
        default_factory=lambda: tuple(
            o.strip()
            for o in os.getenv(
                "ALLOW_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173,http://localhost:3000"
            ).split(",")
            if o.strip()
        )
    )
    jwt_secret: str = field(
        default_factory=lambda: os.getenv("API_SECRET", "twiggy-genie-local-dev-secret")
    )
    city_defaults: dict[str, dict[str, float | str]] = field(
        default_factory=lambda: {
            "Bengaluru": {
                "lat": 12.9716,
                "lng": 77.5946,
                "address": "12 MG Road, Indiranagar, Bengaluru 560038",
            },
            "Mumbai": {
                "lat": 19.0760,
                "lng": 72.8777,
                "address": "44 Linking Road, Bandra West, Mumbai 400050",
            },
            "Delhi": {
                "lat": 28.6139,
                "lng": 77.2090,
                "address": "18 Connaught Place, New Delhi 110001",
            },
            "Hyderabad": {
                "lat": 17.3850,
                "lng": 78.4867,
                "address": "90 Road No. 12, Banjara Hills, Hyderabad 500034",
            },
            "Chennai": {
                "lat": 13.0827,
                "lng": 80.2707,
                "address": "25 Khader Nawaz Khan Rd, Nungambakkam, Chennai 600006",
            },
            "Pune": {
                "lat": 18.5204,
                "lng": 73.8567,
                "address": "7 Koregaon Park, Lane 6, Pune 411001",
            },
        }
    )


def get_settings() -> Settings:
    """Return fresh settings reflecting current environment variables."""
    return Settings()
