"""Shared pytest fixtures for Twiggy Genie using an isolated MongoDB test database."""

from __future__ import annotations

import os
import sys
from pathlib import Path

import pytest

PROJECT_ROOT = Path(__file__).resolve().parent.parent
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

TEST_DB_NAME = os.getenv("TEST_MONGODB_DB", "twiggy_genie_test")
os.environ["MONGODB_DB"] = TEST_DB_NAME

from backend.commerce_service import CommerceService
from backend.db import get_database, seed_database


@pytest.fixture(scope="session")
def test_db():
    db = get_database(db_name=TEST_DB_NAME)
    seed_database(db=db, force=True)
    yield db
    # Clean dynamic collections after test session (keep catalog seeded)
    for col in ("carts", "confirmations", "orders", "agent_conversations"):
        db[col].delete_many({})


@pytest.fixture()
def service(test_db):
    # Reset mutable state between tests
    for col in ("carts", "confirmations", "orders", "agent_conversations"):
        test_db[col].delete_many({})
    yield CommerceService(db=test_db)
