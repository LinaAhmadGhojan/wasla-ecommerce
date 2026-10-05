"""Small helpers shared by routers/services."""
from __future__ import annotations

import math
import re
import secrets
import unicodedata
import uuid
from datetime import datetime
from pathlib import Path
from typing import Any

from fastapi import HTTPException, UploadFile
from sqlalchemy.orm import Session

from .config import settings


def iso(dt: datetime | None) -> str | None:
    return dt.isoformat(timespec="seconds") + "Z" if dt else None


def slugify(value: str, fallback: str = "item") -> str:
    value = unicodedata.normalize("NFKC", value or "").strip().lower()
    value = re.sub(r"[^\w\s-]", "", value, flags=re.UNICODE)
    value = re.sub(r"[\s_-]+", "-", value).strip("-")
    return value or fallback


def unique_slug(db: Session, model: Any, base: str, column: str = "slug", exclude_id: int | None = None) -> str:
    slug = slugify(base)
    candidate, n = slug, 1
    col = getattr(model, column)
    while True:
        q = db.query(model).filter(col == candidate)
        if exclude_id:
            q = q.filter(model.id != exclude_id)
        if not q.first():
            return candidate
        n += 1
        candidate = f"{slug}-{n}"


def paginate(total: int, page: int, per_page: int) -> dict:
    return {
        "current_page": page,
        "last_page": max(1, math.ceil(total / per_page)) if per_page else 1,
        "per_page": per_page,
        "total": total,
    }


def money_fmt(n: int | float) -> str:
    return f"{int(round(n)):,} ل.س"


def media_url(path: str | None) -> str | None:
    """Public URL for a stored path. Remote URLs and web-public assets (/products/…) pass through."""
    if not path:
        return None
    if path.startswith(("http://", "https://", "data:")):
        return path
    if path.startswith("/"):
        return path
    return f"/storage/{path.lstrip('/')}"


UPLOAD_ROOT = Path(settings.upload_dir)
UPLOAD_ROOT.mkdir(parents=True, exist_ok=True)

ALLOWED_IMAGE = {"image/jpeg", "image/png", "image/webp", "image/gif", "image/svg+xml"}
ALLOWED_VIDEO = {"video/mp4", "video/webm", "video/quicktime"}


async def save_upload(file: UploadFile, folder: str, *, kinds: set[str] | None = None, max_mb: int = 5) -> str:
    """Store an upload under uploads/<folder>/ and return the relative storage path."""
    kinds = kinds or ALLOWED_IMAGE
    if file.content_type not in kinds:
        raise HTTPException(422, detail=f"نوع الملف غير مدعوم ({file.content_type}).")
    data = await file.read()
    if len(data) > max_mb * 1024 * 1024:
        raise HTTPException(422, detail=f"حجم الملف أكبر من {max_mb}MB.")
    ext = {"image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp", "image/gif": ".gif",
           "image/svg+xml": ".svg", "video/mp4": ".mp4", "video/webm": ".webm", "video/quicktime": ".mov"}[file.content_type]
    rel = f"{folder.strip('/')}/{datetime.utcnow():%Y/%m}/{uuid.uuid4().hex}{ext}"
    target = UPLOAD_ROOT / rel
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(data)
    return rel


def rand_code(n: int = 4) -> str:
    return secrets.token_hex(n // 2 + 1)[:n].upper()


def validation_error(**errors: str | list[str]) -> HTTPException:
    return HTTPException(
        status_code=422,
        detail={"message": next(iter(errors.values())) if errors else "invalid", "errors": {
            k: (v if isinstance(v, list) else [v]) for k, v in errors.items()
        }},
    )
