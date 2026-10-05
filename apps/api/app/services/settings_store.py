"""StoreSettings — JSON settings persisted in the `settings` table (port of storage/settings/store.json)."""
from __future__ import annotations

from typing import Any

from sqlalchemy.orm import Session

from ..models import Setting

STORE_KEY = "store"

DEFAULT_HOME_SECTIONS: dict[str, dict] = {
    "trending": {"enabled": True, "eyebrow": "الأكثر طلباً", "title": "وصلات مختارة"},
    "new_arrivals": {"enabled": True, "eyebrow": "جديد", "title": "وصل حديثاً"},
    "recommended": {"enabled": True, "eyebrow": "لكِ", "title": "مقترح لكِ"},
    "top_rated": {"enabled": True, "eyebrow": "تقييمات", "title": "الأعلى تقييماً"},
    "recently_viewed": {"enabled": True, "eyebrow": "تاريخك", "title": "شاهدتِه مؤخراً"},
    "favorites": {"enabled": True, "eyebrow": "المفضلة", "title": "مفضلتك"},
}


def get_json(db: Session, key: str, default: Any = None) -> Any:
    row = db.get(Setting, key)
    return row.value if row and row.value is not None else default


def put_json(db: Session, key: str, value: Any) -> None:
    row = db.get(Setting, key)
    if row:
        row.value = value
    else:
        db.add(Setting(key=key, value=value))
    db.commit()


class StoreSettings:
    def __init__(self, db: Session):
        self.db = db
        self._data: dict = get_json(db, STORE_KEY, {}) or {}

    def all(self) -> dict:
        return dict(self._data)

    def get(self, key: str, default: Any = None) -> Any:
        return self._data.get(key, default)

    def put(self, data: dict) -> None:
        self._data = data
        put_json(self.db, STORE_KEY, data)

    def home_sections(self) -> dict[str, dict]:
        saved = self._data.get("home_sections") or {}
        merged = {}
        for key, default in DEFAULT_HOME_SECTIONS.items():
            row = saved.get(key) if isinstance(saved.get(key), dict) else {}
            merged[key] = {
                "enabled": bool(row["enabled"]) if "enabled" in row else default["enabled"],
                "eyebrow": (str(row.get("eyebrow") or "").strip() or default["eyebrow"]),
                "title": (str(row.get("title") or "").strip() or default["title"]),
            }
        return merged

    def home_section_limit(self) -> int:
        try:
            n = int(self._data.get("home_section_limit", 8) or 8)
        except (TypeError, ValueError):
            n = 8
        return max(4, min(24, n))

    def review_rewards(self) -> dict:
        text = int(self._data.get("review_reward_text_syp", 500) or 500)
        photo = int(self._data.get("review_reward_photo_syp", 1000) or 1000)
        return {"text_syp": max(0, text), "with_photo_syp": max(0, photo)}

    def review_reward_for(self, has_media: bool) -> int:
        r = self.review_rewards()
        return r["with_photo_syp"] if has_media else r["text_syp"]

    def return_days_default(self) -> int:
        return max(1, int(self._data.get("return_days_default", 7) or 7))

    def exchange_days_default(self) -> int:
        return max(1, int(self._data.get("exchange_days_default", 7) or 7))

    def enabled_payment_methods(self, all_methods: dict[str, str]) -> dict[str, str]:
        enabled = self._data.get("payment_methods_enabled")
        if enabled is None:
            return dict(all_methods)
        return {k: v for k, v in all_methods.items() if k in enabled}
