"""Visual search — local (dHash + colour histogram via Pillow) or the external CLIP microservice."""
from __future__ import annotations

import io
import math
from pathlib import Path

import httpx
from PIL import Image
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import BASE_DIR, settings
from ..models import Product, ProductImageFeature
from .catalog import CatalogBrowse
from .serializers import ser_product

WEB_PUBLIC = BASE_DIR.parent / "web" / "public"
HIST_BINS = 4
STRUCTURE_W, COLOR_W = 0.55, 0.45


def resolve_path(path: str | None) -> Path | None:
    if not path or path.startswith("http"):
        return None
    rel = path.strip().lstrip("/").replace("\\", "/")
    for base in (WEB_PUBLIC, Path(settings.upload_dir)):
        cand = base / rel
        if cand.is_file():
            return cand
    return None


def product_image_paths(p: Product) -> list[str]:
    paths = [p.image] if p.image else []
    paths += [i.path for i in p.images if i.path]
    uniq: dict[str, None] = {}
    for x in paths:
        x = x.lstrip("/").replace("\\", "/")
        if x and x not in uniq and resolve_path(x):
            uniq[x] = None
    return list(uniq)


def features(img: Image.Image) -> tuple[str, list[float]]:
    img = img.convert("RGB")
    small = img.resize((9, 8), Image.LANCZOS).convert("L")
    px = list(small.getdata())
    bits = ""
    for y in range(8):
        for x in range(8):
            bits += "1" if px[y * 9 + x] > px[y * 9 + x + 1] else "0"
    dhash = f"{int(bits, 2):016x}"
    tiny = img.resize((32, 32), Image.LANCZOS)
    hist = [0.0] * (HIST_BINS ** 3)
    for r, g, b in tiny.getdata():
        idx = (min(HIST_BINS - 1, r * HIST_BINS // 256) * HIST_BINS * HIST_BINS
               + min(HIST_BINS - 1, g * HIST_BINS // 256) * HIST_BINS + min(HIST_BINS - 1, b * HIST_BINS // 256))
        hist[idx] += 1
    total = 32 * 32
    return dhash, [h / total for h in hist]


def hamming(a: str, b: str) -> int:
    return bin(int(a, 16) ^ int(b, 16)).count("1")


def cosine(a: list[float], b: list[float]) -> float:
    n = min(len(a), len(b))
    dot = sum(a[i] * b[i] for i in range(n))
    na, nb = math.sqrt(sum(x * x for x in a[:n])), math.sqrt(sum(x * x for x in b[:n]))
    return dot / (na * nb) if na and nb else 0.0


def index_products(db: Session) -> dict:
    """Rebuild local feature index (admin button / CLI)."""
    db.query(ProductImageFeature).delete()
    indexed, skipped = 0, 0
    for p in db.scalars(select(Product).where(Product.is_active.is_(True))):
        for rel in product_image_paths(p):
            f = resolve_path(rel)
            try:
                with Image.open(f) as im:
                    dh, hist = features(im)
                db.add(ProductImageFeature(product_id=p.id, image_path=rel, dhash=dh, color_hist=hist))
                indexed += 1
            except Exception:  # noqa: BLE001
                skipped += 1
    db.commit()
    return {"indexed": indexed, "skipped": skipped}


def search_by_upload(db: Session, raw: bytes, limit: int | None = None) -> list[dict]:
    limit = limit or settings.image_search_limit
    cat = CatalogBrowse(db)
    if settings.image_search_driver == "clip" and settings.image_search_clip_url:
        r = httpx.post(settings.image_search_clip_url.rstrip("/") + "/search", files={"image": ("q.jpg", raw)},
                       data={"limit": str(limit)}, timeout=180)
        if not r.is_success:
            raise RuntimeError("خدمة البحث بالصورة (CLIP) غير متاحة حالياً.")
        ranked = [(x["product_id"], float(x["score"])) for x in r.json().get("results", []) if float(x["score"]) >= 0.58]
    else:
        try:
            with Image.open(io.BytesIO(raw)) as im:
                qd, qh = features(im)
        except Exception as exc:  # noqa: BLE001
            raise RuntimeError("الصورة غير صالحة.") from exc
        feats = db.scalars(select(ProductImageFeature)).all()
        if not feats:
            index_products(db)
            feats = db.scalars(select(ProductImageFeature)).all()
        best: dict[int, float] = {}
        for f in feats:
            structure = 1 - hamming(qd, f.dhash) / 64
            color = cosine(qh, f.color_hist)
            score = STRUCTURE_W * structure + COLOR_W * color
            if score > best.get(f.product_id, 0):
                best[f.product_id] = score
        ranked = sorted(((pid, s) for pid, s in best.items() if s >= settings.image_search_min_score), key=lambda x: -x[1])[:limit]
    out = []
    for pid, score in ranked:
        p = db.get(Product, pid)
        if p and p.is_active:
            row = ser_product(db, p, cat.cur)
            row["score"] = round(score, 4)
            row["match"] = "strong" if score >= 0.8 else "similar"
            out.append(row)
    return out
