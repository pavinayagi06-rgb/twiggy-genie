"""CLI script to seed MongoDB with the official Twiggy Genie dataset (R001–R120, D0001–D3000)."""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parent.parent
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from backend.db import seed_database


def main() -> None:
    parser = argparse.ArgumentParser(description="Seed Twiggy Genie MongoDB dataset")
    parser.add_argument("--force", action="store_true", help="Upsert all restaurants and dishes even if counts match")
    args = parser.parse_args()
    stats = seed_database(force=args.force)
    print("Seed complete:", stats)


if __name__ == "__main__":
    main()
