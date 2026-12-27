"""Firestore Enterprise + bundled official dataset adapter matching the pymongo subset used by Twiggy Genie.

Activated ONLY when FIRESTORE_DATABASE_ID is set (e.g., on Cloud Run).
- Mutable state (users, carts, confirmations, orders, agent_conversations) is persisted in
  a named Google Cloud Firestore Enterprise database.
- Immutable official catalog (restaurants R001-R120, dishes D0001-D3000) is loaded once from
  bundled JSON files to stay well within Starter Tier daily Firestore read limits and preserve
  exact IDs without ever modifying or faking dataset records.
"""

from __future__ import annotations

import copy
import json
import logging
import os
import re
import uuid
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from google.cloud import firestore

logger = logging.getLogger(__name__)


@dataclass
class _WriteResult:
    upserted_id: Any = None
    matched_count: int = 0
    modified_count: int = 0
    deleted_count: int = 0


def _match_value(doc_val: Any, cond: Any) -> bool:
    if isinstance(cond, dict):
        regex_pat = cond.get("$regex")
        if regex_pat is not None:
            flags = re.IGNORECASE if "i" in str(cond.get("$options", "")) else 0
            return bool(re.search(str(regex_pat), str(doc_val or ""), flags))
        for op, target in cond.items():
            if op == "$gte":
                if doc_val is None or not (doc_val >= target):
                    return False
            elif op == "$lte":
                if doc_val is None or not (doc_val <= target):
                    return False
            elif op == "$in":
                if isinstance(doc_val, list):
                    if not any(v in target for v in doc_val):
                        return False
                elif doc_val not in target:
                    return False
            elif op == "$nin":
                if isinstance(doc_val, list):
                    if any(v in target for v in doc_val):
                        return False
                elif doc_val in target:
                    return False
            elif op == "$options":
                continue
        return True
    if isinstance(doc_val, list) and not isinstance(cond, list):
        return cond in doc_val
    return doc_val == cond


def _matches(doc: dict[str, Any], flt: dict[str, Any] | None) -> bool:
    if not flt:
        return True
    for k, cond in flt.items():
        if not _match_value(doc.get(k), cond):
            return False
    return True


def _apply_projection(doc: dict[str, Any], projection: dict[str, Any] | None) -> dict[str, Any]:
    out = copy.deepcopy(doc)
    if projection and projection.get("_id") == 0:
        out.pop("_id", None)
    return out


def _apply_update(doc: dict[str, Any], update: dict[str, Any], is_insert: bool = False) -> dict[str, Any]:
    updated = copy.deepcopy(doc)
    if "$set" in update:
        for k, v in update["$set"].items():
            updated[k] = copy.deepcopy(v)
    if is_insert and "$setOnInsert" in update:
        for k, v in update["$setOnInsert"].items():
            updated.setdefault(k, copy.deepcopy(v))
    return updated


class _Cursor:
    def __init__(self, docs: list[dict[str, Any]]):
        self._docs = docs

    def sort(self, field: str, direction: int = 1) -> "_Cursor":
        reverse = direction < 0
        self._docs.sort(key=lambda d: (d.get(field) is None, d.get(field) if d.get(field) is not None else ""), reverse=reverse)
        return self

    def limit(self, n: int) -> "_Cursor":
        self._docs = self._docs[:n]
        return self

    def __iter__(self):
        return iter(self._docs)


class CatalogCollection:
    """Fast read-only collection backed by the official restaurants.json / dishes.json dataset."""

    def __init__(self, name: str, docs: list[dict[str, Any]]):
        self.name = name
        self._docs = [copy.deepcopy(d) for d in docs]
        self._by_id = {d["id"]: d for d in self._docs if "id" in d}

    def create_index(self, *args: Any, **kwargs: Any) -> None:
        return None

    def count_documents(self, flt: dict[str, Any] | None = None) -> int:
        if not flt:
            return len(self._docs)
        return sum(1 for d in self._docs if _matches(d, flt))

    def find(self, flt: dict[str, Any] | None = None, projection: dict[str, Any] | None = None) -> _Cursor:
        if flt and set(flt.keys()) == {"id"} and isinstance(flt["id"], str):
            hit = self._by_id.get(flt["id"])
            rows = [_apply_projection(hit, projection)] if hit else []
        else:
            rows = [_apply_projection(d, projection) for d in self._docs if _matches(d, flt)]
        return _Cursor(rows)

    def find_one(
        self,
        flt: dict[str, Any] | None = None,
        projection: dict[str, Any] | None = None,
        sort: list[tuple[str, int]] | None = None,
    ) -> dict[str, Any] | None:
        if flt and set(flt.keys()) == {"id"} and isinstance(flt["id"], str) and not sort:
            hit = self._by_id.get(flt["id"])
            return _apply_projection(hit, projection) if hit else None
        cursor = self.find(flt, projection)
        if sort:
            for field, direction in reversed(sort):
                cursor.sort(field, direction)
        rows = list(cursor)
        return rows[0] if rows else None

    def replace_one(self, flt: dict[str, Any], doc: dict[str, Any], upsert: bool = False) -> _WriteResult:
        # Catalog is bundled read-only from official JSON files; preserve exact records.
        return _WriteResult(matched_count=1, modified_count=0)


class FirestoreCollection:
    """pymongo-like wrapper around a Google Cloud Firestore Enterprise collection."""

    def __init__(self, client: firestore.Client, name: str, key_field: str):
        self._client = client
        self._col = client.collection(name)
        self.name = name
        self._key_field = key_field

    def create_index(self, *args: Any, **kwargs: Any) -> None:
        return None

    def _doc_id_from_doc(self, doc: dict[str, Any]) -> str:
        raw = doc.get(self._key_field)
        return str(raw) if raw is not None else uuid.uuid4().hex

    def _all_docs(self) -> list[tuple[str, dict[str, Any]]]:
        return [(snap.id, snap.to_dict() or {}) for snap in self._col.stream()]

    def _direct_key(self, flt: dict[str, Any] | None) -> str | None:
        if flt and self._key_field in flt and isinstance(flt[self._key_field], str):
            return flt[self._key_field]
        return None

    def count_documents(self, flt: dict[str, Any] | None = None) -> int:
        if not flt:
            return len(self._all_docs())
        return sum(1 for _, d in self._all_docs() if _matches(d, flt))

    def find(self, flt: dict[str, Any] | None = None, projection: dict[str, Any] | None = None) -> _Cursor:
        dk = self._direct_key(flt)
        if dk is not None:
            snap = self._col.document(dk).get()
            rows = []
            if snap.exists:
                data = snap.to_dict() or {}
                if _matches(data, flt):
                    rows.append(_apply_projection(data, projection))
            return _Cursor(rows)
        rows = [_apply_projection(d, projection) for _, d in self._all_docs() if _matches(d, flt)]
        return _Cursor(rows)

    def find_one(
        self,
        flt: dict[str, Any] | None = None,
        projection: dict[str, Any] | None = None,
        sort: list[tuple[str, int]] | None = None,
    ) -> dict[str, Any] | None:
        cursor = self.find(flt, projection)
        if sort:
            for field, direction in reversed(sort):
                cursor.sort(field, direction)
        rows = list(cursor)
        return rows[0] if rows else None

    def insert_one(self, doc: dict[str, Any]) -> _WriteResult:
        doc_id = self._doc_id_from_doc(doc)
        self._col.document(doc_id).set(copy.deepcopy(doc))
        return _WriteResult(upserted_id=doc_id, modified_count=1)

    def replace_one(self, flt: dict[str, Any], doc: dict[str, Any], upsert: bool = False) -> _WriteResult:
        dk = self._direct_key(flt) or self._doc_id_from_doc(doc)
        ref = self._col.document(dk)
        snap = ref.get()
        if not snap.exists:
            if upsert:
                ref.set(copy.deepcopy(doc))
                return _WriteResult(upserted_id=dk, modified_count=1)
            return _WriteResult(matched_count=0, modified_count=0)
        if not _matches(snap.to_dict() or {}, flt):
            if upsert:
                ref.set(copy.deepcopy(doc))
                return _WriteResult(upserted_id=dk, modified_count=1)
            return _WriteResult(matched_count=0, modified_count=0)
        ref.set(copy.deepcopy(doc))
        return _WriteResult(matched_count=1, modified_count=1)

    def update_one(self, flt: dict[str, Any], update: dict[str, Any], upsert: bool = False) -> _WriteResult:
        dk = self._direct_key(flt)
        if dk is not None:
            ref = self._col.document(dk)

            @firestore.transactional
            def _txn_update(transaction):
                snap = ref.get(transaction=transaction)
                if not snap.exists:
                    if upsert:
                        new_doc = _apply_update({self._key_field: dk}, update, is_insert=True)
                        transaction.set(ref, new_doc)
                        return _WriteResult(upserted_id=dk, modified_count=1)
                    return _WriteResult(matched_count=0, modified_count=0)
                cur = snap.to_dict() or {}
                if not _matches(cur, flt):
                    return _WriteResult(matched_count=0, modified_count=0)
                new_doc = _apply_update(cur, update, is_insert=False)
                transaction.set(ref, new_doc)
                return _WriteResult(matched_count=1, modified_count=1)

            return _txn_update(self._client.transaction())

        for doc_id, data in self._all_docs():
            if _matches(data, flt):
                new_doc = _apply_update(data, update, is_insert=False)
                self._col.document(doc_id).set(new_doc)
                return _WriteResult(matched_count=1, modified_count=1)
        return _WriteResult(matched_count=0, modified_count=0)

    def update_many(self, flt: dict[str, Any], update: dict[str, Any]) -> _WriteResult:
        matched = 0
        for doc_id, data in self._all_docs():
            if _matches(data, flt):
                matched += 1
                self._col.document(doc_id).set(_apply_update(data, update, is_insert=False))
        return _WriteResult(matched_count=matched, modified_count=matched)

    def delete_one(self, flt: dict[str, Any]) -> _WriteResult:
        dk = self._direct_key(flt)
        if dk is not None:
            ref = self._col.document(dk)
            snap = ref.get()
            if snap.exists and _matches(snap.to_dict() or {}, flt):
                ref.delete()
                return _WriteResult(deleted_count=1)
            return _WriteResult(deleted_count=0)
        for doc_id, data in self._all_docs():
            if _matches(data, flt):
                self._col.document(doc_id).delete()
                return _WriteResult(deleted_count=1)
        return _WriteResult(deleted_count=0)


class FirestoreDatabase:
    """Database facade combining Firestore Enterprise mutable state with the official JSON catalog."""

    def __init__(self, project_id: str | None, database_id: str, dataset_dir: Path):
        self.name = f"firestore:{database_id}"
        self._client = firestore.Client(project=project_id or None, database=database_id)

        r_path = dataset_dir / "restaurants.json"
        d_path = dataset_dir / "dishes.json"
        restaurants = json.loads(r_path.read_text(encoding="utf-8")) if r_path.exists() else []
        dishes = json.loads(d_path.read_text(encoding="utf-8")) if d_path.exists() else []

        self.restaurants = CatalogCollection("restaurants", restaurants)
        self.dishes = CatalogCollection("dishes", dishes)
        self.users = FirestoreCollection(self._client, "users", "user_id")
        self.carts = FirestoreCollection(self._client, "carts", "user_id")
        self.confirmations = FirestoreCollection(self._client, "confirmations", "confirmation_id")
        self.orders = FirestoreCollection(self._client, "orders", "order_id")
        self.agent_conversations = FirestoreCollection(self._client, "agent_conversations", "session_id")
        logger.info(
            "Initialized FirestoreDatabase(%s) with %d restaurants & %d dishes from %s",
            database_id,
            len(restaurants),
            len(dishes),
            dataset_dir,
        )

    def command(self, name: str) -> dict[str, int]:
        if name == "ping":
            # Lightweight connectivity check
            list(self._client.collection("users").limit(1).stream())
            return {"ok": 1}
        return {"ok": 1}
