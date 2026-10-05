"""طلباتي (Express): browse/facets/item/store/similar + errand quotes (port of ExpressBrowseService + ExpressErrandQuoteService)."""
from __future__ import annotations

import copy

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, selectinload

from .. import config
from ..models import ExpressCategory, ExpressMenuItem, ExpressStore, utcnow
from ..utils import money_fmt
from .settings_store import get_json, put_json

ERRAND_PRICING_KEY = "express_errand_pricing"


def media(path: str | None) -> str | None:
    if not path:
        return None
    if path.startswith(("http://", "https://")):
        return path
    rel = path.lstrip("/")
    # prefer the optimised .webp that ships with the web app
    if rel.lower().endswith((".jpg", ".jpeg", ".png")):
        rel = rel.rsplit(".", 1)[0] + ".webp"
    return "/" + rel


def active_store():
    return (ExpressStore.status == "active", ExpressStore.is_open.is_(True))


def _eff_price():
    return func.coalesce(func.nullif(ExpressMenuItem.sale_price_syp, 0), ExpressMenuItem.price_syp)


def ser_store(s: ExpressStore) -> dict:
    return {
        "id": s.id, "name": s.store_name, "slug": s.slug, "cuisine": s.cuisine, "eta": s.eta_label,
        "etaMin": int(s.eta_max_minutes), "rating": float(s.rating), "category": s.category.slug if s.category else "all",
        "image": media(s.banner or s.logo), "delivery_fee_syp": int(s.delivery_fee_syp), "is_featured": bool(s.is_featured),
    }


def ser_item(i: ExpressMenuItem) -> dict:
    price = i.effective_price
    has_sale = bool(i.sale_price_syp and i.sale_price_syp > 0 and i.sale_price_syp < i.price_syp)
    eta_min = i.eta_min_minutes or (i.store.eta_max_minutes if i.store else None) or 30
    return {
        "id": i.id, "name": i.name, "store": i.store.store_name if i.store else None, "storeId": i.express_store_id,
        "category": (i.category.slug if i.category else None) or (i.store.category.slug if i.store and i.store.category else None) or "all",
        "cuisine": i.store.cuisine if i.store else None, "price": money_fmt(price), "priceNum": price,
        "oldPrice": money_fmt(i.price_syp) if has_sale else None, "eta": f"{eta_min} د", "etaMin": int(eta_min),
        "rating": float(i.rating), "offer": bool(i.is_offer or has_sale), "image": media(i.image),
        "unit_label": i.unit_label,
    }


class ExpressBrowse:
    def __init__(self, db: Session):
        self.db = db

    def categories_payload(self) -> list[dict]:
        cats = self.db.scalars(select(ExpressCategory).where(ExpressCategory.is_active.is_(True)).order_by(ExpressCategory.sort_order)).all()
        return [{"key": "all", "label": "الكل", "id": None}] + [
            {"key": c.slug, "label": c.name, "id": c.id, "icon": c.icon, "image": c.image} for c in cats]

    @staticmethod
    def _eta_max(p: dict) -> int | None:
        return {"fast": 20, "medium": 35}.get(str(p.get("eta") or "all"))

    @staticmethod
    def _rating_min(p: dict) -> float:
        key = str(p.get("rating") or "all")
        try:
            return 0.0 if key in ("all", "") else float(key)
        except ValueError:
            return 0.0

    def _stores(self, p: dict) -> list[ExpressStore]:
        q = (select(ExpressStore).options(selectinload(ExpressStore.category))
             .where(*active_store()).order_by(ExpressStore.is_featured.desc(), ExpressStore.rating.desc()))
        cat = p.get("category")
        if cat and cat != "all":
            q = q.where(ExpressStore.express_category_id.in_(select(ExpressCategory.id).where(ExpressCategory.slug == cat)))
        if p.get("cuisine"):
            q = q.where(ExpressStore.cuisine == p["cuisine"])
        eta = self._eta_max(p)
        if eta is not None:
            q = q.where(ExpressStore.eta_max_minutes <= eta)
        if str(p.get("fast_only")).lower() in ("1", "true"):
            q = q.where(ExpressStore.eta_max_minutes <= 25)
        rmin = self._rating_min(p)
        if rmin > 0:
            q = q.where(ExpressStore.rating >= rmin)
        term = (p.get("q") or "").strip()
        if term:
            like = f"%{term}%"
            q = q.where(or_(ExpressStore.store_name.like(like), ExpressStore.cuisine.like(like),
                            ExpressStore.id.in_(select(ExpressMenuItem.express_store_id).where(ExpressMenuItem.name.like(like)))))
        return list(self.db.scalars(q).all())

    def _items(self, p: dict, stores: list[ExpressStore]) -> list[ExpressMenuItem]:
        ids = [s.id for s in stores]
        if not ids:
            return []
        q = (select(ExpressMenuItem).options(selectinload(ExpressMenuItem.store).selectinload(ExpressStore.category),
                                             selectinload(ExpressMenuItem.category))
             .where(ExpressMenuItem.is_active.is_(True), ExpressMenuItem.express_store_id.in_(ids)))
        cat = p.get("category")
        if cat and cat != "all":
            q = q.where(or_(
                ExpressMenuItem.express_category_id.in_(select(ExpressCategory.id).where(ExpressCategory.slug == cat)),
                ExpressMenuItem.express_store_id.in_(select(ExpressStore.id).where(
                    ExpressStore.express_category_id.in_(select(ExpressCategory.id).where(ExpressCategory.slug == cat))))))
        if p.get("store_id"):
            q = q.where(ExpressMenuItem.express_store_id == int(p["store_id"]))
        if p.get("cuisine"):
            q = q.where(ExpressMenuItem.express_store_id.in_(select(ExpressStore.id).where(ExpressStore.cuisine == p["cuisine"])))
        eta = self._eta_max(p)
        if eta is not None:
            q = q.where(or_(ExpressMenuItem.eta_min_minutes <= eta, (ExpressMenuItem.eta_min_minutes.is_(None)) & ExpressMenuItem.express_store_id.in_(
                select(ExpressStore.id).where(ExpressStore.eta_max_minutes <= eta))))
        if str(p.get("fast_only")).lower() in ("1", "true"):
            q = q.where(or_(ExpressMenuItem.eta_min_minutes <= 25, (ExpressMenuItem.eta_min_minutes.is_(None)) & ExpressMenuItem.express_store_id.in_(
                select(ExpressStore.id).where(ExpressStore.eta_max_minutes <= 25))))
        rmin = self._rating_min(p)
        if rmin > 0:
            q = q.where(ExpressMenuItem.rating >= rmin)
        if str(p.get("offers_only")).lower() in ("1", "true"):
            q = q.where(ExpressMenuItem.is_offer.is_(True))
        if p.get("min_price"):
            q = q.where(_eff_price() >= int(p["min_price"]))
        if p.get("max_price"):
            q = q.where(_eff_price() <= int(p["max_price"]))
        term = (p.get("q") or "").strip()
        if term:
            like = f"%{term}%"
            q = q.where(or_(ExpressMenuItem.name.like(like), ExpressMenuItem.description.like(like), ExpressMenuItem.ingredients.like(like)))
        sort = str(p.get("sort") or "recommended")
        if sort == "fastest":
            q = q.order_by(func.coalesce(ExpressMenuItem.eta_min_minutes, 999).asc())
        elif sort == "price_asc":
            q = q.order_by(_eff_price().asc())
        elif sort == "price_desc":
            q = q.order_by(_eff_price().desc())
        elif sort == "rating":
            q = q.order_by(ExpressMenuItem.rating.desc())
        else:
            q = q.order_by(ExpressMenuItem.is_featured.desc(), ExpressMenuItem.is_offer.desc(), ExpressMenuItem.sort_order)
        return list(self.db.scalars(q).all())

    def browse(self, p: dict) -> dict:
        stores = self._stores(p)
        items = self._items(p, stores)
        return {
            "categories": self.categories_payload(),
            "stores": [ser_store(s) for s in stores], "items": [ser_item(i) for i in items],
            "meta": {"sort": p.get("sort") or "recommended", "stores_count": len(stores), "items_count": len(items)},
        }

    def facets(self) -> dict:
        cuisines = [c for (c,) in self.db.execute(select(ExpressStore.cuisine).where(
            *active_store(), ExpressStore.cuisine.is_not(None), ExpressStore.cuisine != "").distinct().order_by(ExpressStore.cuisine))]
        return {
            "categories": self.categories_payload(), "cuisines": cuisines,
            "eta": [{"key": "all", "label": "الكل", "max_min": None}, {"key": "fast", "label": "خلال 20 دقيقة", "max_min": 20},
                    {"key": "medium", "label": "خلال 35 دقيقة", "max_min": 35}, {"key": "any", "label": "أي وقت", "max_min": None}],
            "ratings": [{"key": "all", "label": "الكل", "min": 0}, {"key": "4.5", "label": "4.5 فأكثر", "min": 4.5},
                        {"key": "4", "label": "4 فأكثر", "min": 4}, {"key": "3.5", "label": "3.5 فأكثر", "min": 3.5}],
            "sort": [{"key": "recommended", "label": "المقترح"}, {"key": "fastest", "label": "الأسرع توصيلاً"},
                     {"key": "price_asc", "label": "السعر من الأقل"}, {"key": "price_desc", "label": "السعر من الأعلى"},
                     {"key": "rating", "label": "الأعلى تقييماً"}],
        }

    def item(self, item_id: int) -> dict | None:
        i = self.db.scalar(
            select(ExpressMenuItem).options(
                selectinload(ExpressMenuItem.store).selectinload(ExpressStore.category), selectinload(ExpressMenuItem.category),
                selectinload(ExpressMenuItem.variants), selectinload(ExpressMenuItem.extras))
            .where(ExpressMenuItem.id == item_id, ExpressMenuItem.is_active.is_(True)))
        if not i or not i.store or i.store.status != "active" or not i.store.is_open:
            return None
        variants = [{
            "id": v.id, "label": v.label, "unit_label": v.unit_label, "price": money_fmt(v.effective_price),
            "priceNum": v.effective_price,
            "oldPrice": money_fmt(v.price_syp) if v.sale_price_syp and v.sale_price_syp < v.price_syp else None,
            "is_default": bool(v.is_default),
        } for v in i.variants if v.is_active]
        groups: dict[str, list] = {}
        for e in i.extras:
            if not e.is_active:
                continue
            d = int(e.price_delta_syp)
            groups.setdefault(e.group_name, []).append({
                "id": e.id, "label": e.label, "price_delta": d,
                "price_delta_label": (f"+{d:,} ل.س" if d > 0 else (f"{d:,} ل.س" if d < 0 else None)),
                "is_default": bool(e.is_default),
            })
        extra_groups = [{"name": n, "choices": c} for n, c in groups.items()]
        item = {**ser_item(i), "description": i.description, "unit_label": i.unit_label, "serving_note": i.serving_note,
                "ingredients": i.ingredients, "store_slug": i.store.slug, "delivery_fee_syp": int(i.store.delivery_fee_syp),
                "store_eta": i.store.eta_label, "total_reviews": int(i.total_reviews), "variants": variants,
                "extra_groups": extra_groups}
        return {"item": item, "store": ser_store(i.store)}

    def similar(self, item_id: int) -> dict:
        i = self.db.get(ExpressMenuItem, item_id)
        if not i or not i.is_active:
            return {"items": []}
        base = select(ExpressMenuItem).options(selectinload(ExpressMenuItem.store).selectinload(ExpressStore.category),
                                               selectinload(ExpressMenuItem.category)).where(
            ExpressMenuItem.is_active.is_(True), ExpressMenuItem.id != i.id)
        same_store = list(self.db.scalars(base.where(ExpressMenuItem.express_store_id == i.express_store_id)
                                          .order_by(ExpressMenuItem.is_featured.desc(), ExpressMenuItem.rating.desc()).limit(4)))
        q = base.where(ExpressMenuItem.id.not_in([s.id for s in same_store] or [0]))
        if i.express_category_id:
            q = q.where(ExpressMenuItem.express_category_id == i.express_category_id)
        same_cat = list(self.db.scalars(q.order_by(ExpressMenuItem.rating.desc()).limit(8)))
        merged = list({x.id: x for x in same_store + same_cat}.values())[:8]
        return {"items": [ser_item(x) for x in merged]}

    def store(self, store_id: int, tab: str | None = None) -> dict | None:
        s = self.db.scalar(select(ExpressStore).options(selectinload(ExpressStore.category))
                           .where(ExpressStore.id == store_id, *active_store()))
        if not s:
            return None
        q = (select(ExpressMenuItem).options(selectinload(ExpressMenuItem.store).selectinload(ExpressStore.category),
                                             selectinload(ExpressMenuItem.category))
             .where(ExpressMenuItem.is_active.is_(True), ExpressMenuItem.express_store_id == s.id))
        if tab == "offers":
            q = q.where(or_(ExpressMenuItem.is_offer.is_(True), ExpressMenuItem.sale_price_syp < ExpressMenuItem.price_syp))
        elif tab == "new":
            from datetime import timedelta
            q = q.where(ExpressMenuItem.created_at >= utcnow() - timedelta(days=14))
        items = self.db.scalars(q.order_by(ExpressMenuItem.is_featured.desc(), ExpressMenuItem.sort_order)).all()
        return {
            "store": {**ser_store(s), "description": s.description, "area": s.area, "total_reviews": int(s.total_reviews)},
            "items": [ser_item(i) for i in items], "meta": {"tab": tab or "all"},
        }


# ───────────────────────────── errands ─────────────────────────────
def errand_pricing(db: Session) -> dict:
    """Admin overrides stored in settings are merged over the defaults."""
    cfg = copy.deepcopy(config.DEFAULT_ERRAND_PRICING)
    saved = get_json(db, ERRAND_PRICING_KEY, None)
    if isinstance(saved, dict):
        for k, v in saved.items():
            if isinstance(v, dict) and isinstance(cfg.get(k), dict):
                cfg[k].update(v)
            else:
                cfg[k] = v
    return cfg


def save_errand_pricing(db: Session, cfg: dict) -> None:
    put_json(db, ERRAND_PRICING_KEY, cfg)


CATEGORY_LABELS = {"pharmacy": "صيدلية", "produce": "خضرة", "household": "منزل", "other": "أخرى"}
SIZE_LABELS = {"small": "صغير", "medium": "متوسط", "large": "كبير"}


def _line(key: str, label: str, amount: int, **meta) -> dict:
    out = {"key": key, "label": label, "amount_syp": int(amount), "amount_label": money_fmt(amount)}
    if meta:
        out["meta"] = meta
    return out


def _carrier(cfg: dict, key: str | None) -> dict | None:
    return next((c for c in cfg.get("carriers", []) if c["key"] == key), None)


def quote_errand(db: Session, data: dict) -> dict:
    cfg = errand_pricing(db)
    service = data.get("service_type") or "local_errand"
    urgency = "urgent" if data.get("urgency") == "urgent" else "normal"
    lines: list[dict] = []
    if service == "local_errand":
        local = cfg["local_errand"]
        cat = data.get("category") or "grocery"
        n = max(1, int(data.get("items_count") or 1))
        base = int(local["category_fees"].get(cat, local["base_fee_syp"]))
        per = int(local["per_item_syp"])
        extra = max(0, n - 1) * per
        lines.append(_line("base", f"أجور مشوار · {CATEGORY_LABELS.get(cat, 'بقالة')}", base))
        if extra:
            lines.append(_line("items", f"أغراض إضافية ({n - 1}×)", extra))
        total = base + extra
        carrier = _carrier(cfg, "wasla") or {"key": "wasla", "label": "wasla", "available": True, "fee_markup_syp": 0}
    else:
        frm = (data.get("origin_governorate") or "").strip()
        to = (data.get("destination_governorate") or "").strip()
        size = data.get("parcel_size") or "unknown"
        route = _route(cfg, frm, to)
        requested = data.get("shipping_carrier")
        carrier = (_carrier(cfg, requested) if requested else None)
        if not carrier:
            default = _carrier(cfg, route["carrier"])
            carrier = default if default and default.get("available", True) else next(
                (c for c in cfg["carriers"] if c.get("available", True)),
                {"key": "qadmous", "label": "شحن قدموس", "available": True, "fee_markup_syp": 0})
        lines.append(_line("route", f"مسار: {frm} ← {to}", route["fee_syp"], same_gov=route["same_gov"]))
        size_fee = int(cfg["parcel_sizes"].get(size, cfg["parcel_sizes"].get("unknown", 60000)))
        lines.append(_line("size", f"حجم الطرد · {SIZE_LABELS.get(size, 'غير محدد')}", size_fee))
        markup = int(carrier.get("fee_markup_syp") or 0)
        if markup > 0:
            lines.append(_line("carrier", f"خدمة {carrier['label']}", markup))
        total = route["fee_syp"] + size_fee + markup
    if urgency == "urgent":
        mult = float(cfg["local_errand"].get("urgent_multiplier", 1.35))
        extra = int(round(total * (mult - 1)))
        if extra > 0:
            lines.append(_line("urgent", "أولوية مستعجلة", extra))
            total += extra
    return {
        "currency": "SYP", "total_syp": total, "total_label": money_fmt(total), "lines": lines, "service_type": service,
        "shipping_carrier": carrier.get("key"), "carrier_label": carrier.get("label"),
        "carrier_available": bool(carrier.get("available", True)),
        "disclaimer": ("هذا سعر خدمة المشوار والتوصيل فقط — فاتورة البقالة/الصيدلية تُدفع عند الاستلام."
                       if service == "local_errand"
                       else "السعر شامل أجور الشحن حسب المسار والحجم — لا يشمل قيمة محتوى الطرد إن وُجد."),
        "valid_minutes": 30,
    }


def _route(cfg: dict, frm: str, to: str) -> dict:
    default = {"fee_syp": int(cfg.get("default_inter_governorate_fee_syp", 95000)), "same_gov": False, "carrier": "qadmous"}
    if not frm or not to:
        return default
    if frm == to:
        return {"fee_syp": int(cfg.get("same_governorate_fee_syp", 25000)), "same_gov": True, "carrier": "wasla"}
    for r in cfg.get("governorate_routes", []):
        if r["from"] == frm and r["to"] == to:
            return {"fee_syp": int(r["fee_syp"]), "same_gov": False, "carrier": r.get("carrier", "qadmous")}
    return default
