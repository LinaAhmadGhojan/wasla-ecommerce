"""Public catalog endpoints: home, browse, facets, suggestions, compare, product detail, currency, config…"""
from __future__ import annotations

from fastapi import APIRouter, Depends, File, HTTPException, Query, Request, UploadFile
from fastapi.responses import JSONResponse, Response
from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload

from .. import config
from ..config import settings
from ..db import get_db
from ..deps import optional_user
from ..models import (
    Attribute, Brand, Category, Collection, ExternalPlatform, OrderItem, Product, User, Wishlist,
)
from ..services import image_search
from ..services.catalog import CatalogBrowse
from ..services.commerce import preview_coupon
from ..services.currency import CurrencyService
from ..services.serializers import ser_brand, ser_category, ser_product
from ..services.settings_store import StoreSettings
from ..utils import media_url

router = APIRouter(tags=["catalog"])


def _cache(response: Response, max_age: int = 30, swr: int = 90) -> None:
    response.headers["Cache-Control"] = f"public, max-age={max_age}, stale-while-revalidate={swr}"


# ───────────────────────────── bootstrap config ─────────────────────────────
@router.get("/v1/config")
def bootstrap(db: Session = Depends(get_db)):
    """Everything the storefront used to receive via `window.WASLA_*` globals."""
    cur = CurrencyService(db)
    st = StoreSettings(db)
    return {
        "currency": {**cur.snapshot(), "label_syp": config.CURRENCY_LABELS["SYP"], "label_aed": config.CURRENCY_LABELS["AED"]},
        "payments": {
            "methods": st.enabled_payment_methods(config.PAYMENT_METHODS), "instructions": config.PAYMENT_INSTRUCTIONS,
            "icons": config.PAYMENT_ICONS, "brand": config.PAYMENT_BRAND, "accounts": config.PAYMENT_ACCOUNTS,
            "rules": config.PAYMENT_RULES, "no_receipt": config.PAYMENT_NO_RECEIPT,
        },
        "shipping": {"methods": config.shipping_methods(), "gift_wrapping_fee": settings.gift_wrapping_fee},
        "auth": {"google": bool(settings.social_login_enabled and settings.google_client_id),
                 "apple": bool(settings.social_login_enabled and settings.apple_client_id),
                 "google_client_id": settings.google_client_id},
        "store": {"name": st.get("store_name") or "وصلة", "whatsapp_support": st.get("whatsapp_support"),
                  "maintenance_mode": bool(st.get("maintenance_mode", False))},
        "governorates": config.SYRIA_GOVERNORATES, "warehouse": config.WAREHOUSE,
    }


@router.get("/v1/currency")
def currency(db: Session = Depends(get_db)):
    cur = CurrencyService(db)
    return {"procurement_currency": "AED", "customer_currency": "SYP", "aed_to_syp": cur.rate,
            "product_fee_aed": cur.product_fee_aed, "accessory_fee_aed": cur.accessory_fee_aed, "label_syp": "ل.س"}


@router.get("/v1/coupons/preview")
def coupon_preview(code: str = Query(max_length=60), subtotal: float = Query(ge=0), db: Session = Depends(get_db)):
    return preview_coupon(db, code, subtotal)


@router.get("/v1/shipping-methods")
def shipping_methods_ep():
    return {"methods": config.shipping_methods(), "gift_wrapping_fee": settings.gift_wrapping_fee}


# ───────────────────────────── home ─────────────────────────────
@router.get("/v1/home")
def home(db: Session = Depends(get_db), user: User | None = Depends(optional_user)):
    st = StoreSettings(db)
    cur = CurrencyService(db)
    limit = st.home_section_limit()
    out = []

    def by_ids(ids: list[int]) -> list[dict]:
        if not ids:
            return []
        rows = {p.id: p for p in db.scalars(
            select(Product).options(selectinload(Product.vendor), selectinload(Product.category).selectinload(Category.parent),
                                    selectinload(Product.brand)).where(Product.is_active.is_(True), Product.id.in_(ids)))}
        return [ser_product(db, rows[i], cur) for i in ids if i in rows]

    def catalog_section(key: str) -> list[dict]:
        q = (select(Product).options(selectinload(Product.vendor), selectinload(Product.category).selectinload(Category.parent),
                                     selectinload(Product.brand)).where(Product.is_active.is_(True)))
        if key == "trending":
            sales = [pid for (pid,) in db.execute(
                select(OrderItem.product_id).where(OrderItem.product_id.is_not(None)).group_by(OrderItem.product_id)
                .order_by(func.sum(OrderItem.quantity).desc()).limit(limit))]
            if sales:
                products = by_ids(sales)
                if len(products) >= 4:
                    return products
            q = q.order_by(Product.is_featured.desc(), Product.created_at.desc())
        elif key == "recommended":
            q = q.order_by(Product.is_featured.desc(), Product.created_at.desc())
        elif key == "top_rated":
            q = q.order_by(Product.rating.desc(), Product.total_reviews.desc(), Product.created_at.desc())
        else:
            q = q.order_by(Product.created_at.desc())
        return [ser_product(db, p, cur) for p in db.scalars(q.limit(limit))]

    for key, cfg in st.home_sections().items():
        if not cfg["enabled"]:
            continue
        section = {"key": key, "eyebrow": cfg["eyebrow"], "title": cfg["title"], "client_fill": key == "recently_viewed",
                   "requires_auth": key == "favorites", "products": [], "empty_hint": None}
        if key == "recently_viewed":
            section["empty_hint"] = "تصفّحي المنتجات لتظهر هنا."
        elif key == "favorites":
            if not user:
                section["empty_hint"], section["login_required"] = "سجّلي دخولك لعرض المفضلة.", True
            else:
                ids = [pid for (pid,) in db.execute(select(Wishlist.product_id).where(Wishlist.user_id == user.id)
                                                    .order_by(Wishlist.id.desc()).limit(limit))]
                section["products"] = by_ids(ids)
                section["empty_hint"] = None if ids else "ما في منتجات بمفضلتك بعد. اضغطي ♡ على أي منتج."
        else:
            section["products"] = catalog_section(key)
        out.append(section)
    return {"sections": out, "limit": limit}


# ───────────────────────────── catalog ─────────────────────────────
def _params(request: Request) -> dict:
    return {k: v for k, v in request.query_params.items()}


@router.get("/v1/catalog")
def catalog(request: Request, response: Response, db: Session = Depends(get_db)):
    _cache(response)
    return CatalogBrowse(db).browse(_params(request))


@router.get("/v1/catalog/facets")
def facets(request: Request, response: Response, db: Session = Depends(get_db)):
    _cache(response)
    return CatalogBrowse(db).facets(_params(request))


@router.get("/v1/catalog/suggestions")
def suggestions(q: str = "", limit: int = 10, db: Session = Depends(get_db)):
    return CatalogBrowse(db).suggestions(q, limit)


@router.get("/v1/catalog/trending-searches")
def trending(limit: int = 12, db: Session = Depends(get_db)):
    return {"data": CatalogBrowse(db).trending(limit)}


@router.api_route("/v1/catalog/compare", methods=["GET", "POST"])
async def compare(request: Request, db: Session = Depends(get_db)):
    ids = request.query_params.get("ids")
    if request.method == "POST":
        try:
            body = await request.json()
            ids = body.get("ids", ids)
        except Exception:  # noqa: BLE001
            pass
    if isinstance(ids, str):
        ids = ids.split(",")
    ids = [int(i) for i in (ids or []) if str(i).strip().isdigit()]
    return CatalogBrowse(db).compare(ids)


@router.get("/v1/catalog/collections")
def collections(db: Session = Depends(get_db)):
    rows = db.scalars(select(Collection).where(Collection.is_active.is_(True)).order_by(Collection.sort_order, Collection.name)).all()
    return [{"id": c.id, "name": c.name, "slug": c.slug, "description": c.description, "image": media_url(c.image)} for c in rows]


@router.get("/v1/catalog/collections/{collection_id}")
def collection_show(collection_id: int, db: Session = Depends(get_db)):
    c = db.get(Collection, collection_id)
    if not c:
        raise HTTPException(404, detail="Not found")
    cur = CurrencyService(db)
    return {"id": c.id, "name": c.name, "slug": c.slug, "description": c.description, "image": media_url(c.image),
            "products": [ser_product(db, p, cur) for p in c.products if p.is_active]}


@router.get("/v1/products/{product_id}/similar")
def similar(product_id: int, limit: int = 8, db: Session = Depends(get_db)):
    p = db.get(Product, product_id)
    if not p:
        raise HTTPException(404, detail="Not found")
    return {"data": CatalogBrowse(db).similar(p, limit)}


@router.post("/v1/products/{product_id}/view")
def record_view(product_id: int, db: Session = Depends(get_db)):
    p = db.get(Product, product_id)
    if not p:
        raise HTTPException(404, detail="Not found")
    p.view_count = (p.view_count or 0) + 1
    db.commit()
    return {"ok": True, "view_count": p.view_count}


@router.post("/v1/products/search-by-image")
async def search_by_image(image: UploadFile = File(...), limit: int | None = None, db: Session = Depends(get_db)):
    if image.content_type not in ("image/jpeg", "image/png", "image/webp", "image/gif"):
        raise HTTPException(422, detail="الملف يجب أن يكون صورة.")
    raw = await image.read()
    if len(raw) > 8 * 1024 * 1024:
        raise HTTPException(422, detail="حجم الصورة أكبر من 8MB.")
    try:
        hits = image_search.search_by_upload(db, raw, limit)
    except RuntimeError as exc:
        return JSONResponse({"message": str(exc), "data": []}, status_code=503)
    return {"driver": settings.image_search_driver, "count": len(hits), "data": hits, "products": hits}


# ───────────────────────────── legacy flat product API ─────────────────────────────
@router.get("/products")
def products_index(request: Request, db: Session = Depends(get_db)):
    p = _params(request)
    cur = CurrencyService(db)
    q = (select(Product).options(selectinload(Product.vendor), selectinload(Product.category).selectinload(Category.parent),
                                 selectinload(Product.brand)).where(Product.is_active.is_(True)))
    if p.get("ids"):
        ids = list(dict.fromkeys(int(x) for x in p["ids"].split(",") if x.strip().isdigit()))[:24]
        if ids:
            q = q.where(Product.id.in_(ids))
    if p.get("category_id"):
        q = q.where(Product.category_id.in_(CatalogBrowse(db).category_tree_ids(int(p["category_id"]))))
    if p.get("q"):
        q = q.where(Product.name.like(f"%{p['q']}%"))
    if p.get("brand_id"):
        q = q.where(Product.brand_id == int(p["brand_id"]))
    sort = p.get("sort")
    q = {
        "price_asc": q.order_by(Product.price.asc()), "price_desc": q.order_by(Product.price.desc()),
        "top_rated": q.order_by(Product.rating.desc(), Product.total_reviews.desc()),
        "trending": q.order_by(Product.is_featured.desc(), Product.created_at.desc()),
    }.get(sort or "", q.order_by(Product.created_at.desc()))
    per = 16
    page = max(1, int(p.get("page") or 1))
    total = db.scalar(select(func.count()).select_from(q.order_by(None).subquery())) or 0
    rows = db.scalars(q.limit(per).offset((page - 1) * per)).all()
    return {"current_page": page, "data": [ser_product(db, r, cur) for r in rows], "per_page": per, "total": total,
            "last_page": max(1, -(-total // per))}


@router.get("/products/{product_id}")
def product_show(product_id: int, db: Session = Depends(get_db)):
    p = db.scalar(select(Product).options(
        selectinload(Product.vendor), selectinload(Product.category).selectinload(Category.parent), selectinload(Product.brand),
        selectinload(Product.variants), selectinload(Product.images)).where(Product.id == product_id))
    if not p:
        raise HTTPException(404, detail="Not found")
    out = ser_product(db, p, detail=True)
    if p.brand:
        out["brand"]["products_count"] = db.scalar(select(func.count(Product.id)).where(Product.brand_id == p.brand_id)) or 0
    return out


@router.get("/categories")
def categories(db: Session = Depends(get_db)):
    rows = db.scalars(select(Category).options(selectinload(Category.children)).where(Category.is_active.is_(True)).order_by(Category.name)).all()
    from ..services.catalog import used_category_ids
    used = used_category_ids(db)
    rows = [c for c in rows if c.id in used or any(ch.id in used for ch in c.children)]  # hide empty categories
    return [{**ser_category(c, with_parent=False), "children": [ser_category(ch, with_parent=False) for ch in c.children if ch.id in used]} for c in rows]


@router.get("/categories/{category_id}")
def category_show(category_id: int, db: Session = Depends(get_db)):
    c = db.get(Category, category_id)
    if not c:
        raise HTTPException(404, detail="Not found")
    cur = CurrencyService(db)
    prods = db.scalars(select(Product).where(Product.category_id == c.id, Product.is_active.is_(True)).limit(48)).all()
    return {**ser_category(c), "children": [ser_category(ch, with_parent=False) for ch in c.children],
            "products": [ser_product(db, p, cur) for p in prods]}


@router.get("/v1/brands")
def brands(db: Session = Depends(get_db)):
    rows = db.scalars(select(Brand).where(Brand.is_active.is_(True)).order_by(Brand.name)).all()
    return {"data": [ser_brand(b) for b in rows], "total": len(rows)}


@router.get("/v1/brands/{brand_id}")
def brand_show(brand_id: int, db: Session = Depends(get_db)):
    b = db.get(Brand, brand_id)
    if not b:
        raise HTTPException(404, detail="Not found")
    cur = CurrencyService(db)
    prods = db.scalars(select(Product).where(Product.brand_id == b.id, Product.is_active.is_(True))).all()
    return {**ser_brand(b), "products": [ser_product(db, p, cur) for p in prods]}


@router.get("/v1/attributes")
def attributes(db: Session = Depends(get_db)):
    rows = db.scalars(select(Attribute).options(selectinload(Attribute.values)).order_by(Attribute.name)).all()
    return [{"id": a.id, "name": a.name, "slug": a.slug, "type": a.type,
             "values": [{"id": v.id, "value": v.value} for v in a.values]} for a in rows]


@router.get("/v1/external-platforms")
def external_platforms(db: Session = Depends(get_db)):
    rows = db.scalars(select(ExternalPlatform).where(ExternalPlatform.is_active.is_(True), ExternalPlatform.status == "active")
                      .order_by(ExternalPlatform.name)).all()
    return [{"id": p.id, "name": p.name, "slug": p.slug, "logo": p.logo, "website": p.website, "type": p.type,
             "currency": p.currency, "country": p.country} for p in rows]


# ───────────────────────────── generated placeholders ─────────────────────────────
_PALETTES = {
    "women": ("#fde2ec", "#f4a6c0", "#8a2b52"), "men": ("#dfe9f5", "#98b4d8", "#26466f"), "shoes": ("#fdebd3", "#f2b97a", "#7a4210"),
    "bags": ("#efe3d3", "#cfa77c", "#5c3a1e"), "beauty": ("#fbe1ee", "#e8a3c8", "#7b2a5a"), "home": ("#e1efe4", "#9ccaa6", "#2c5a3a"),
    "electronics": ("#e0eaf2", "#9bb5d0", "#243f5c"), "kids": ("#fff2c7", "#f5d56a", "#7a5b00"), "product": ("#e3f1f3", "#8ec9d1", "#0d5560"),
}
_ICONS = {"women": "👗", "men": "👔", "shoes": "👟", "bags": "👜", "beauty": "💄", "home": "🏠", "electronics": "📱", "kids": "🧸", "product": "🛍️"}


@router.get("/placeholder/{kind}/{seed}.svg")
def placeholder(kind: str, seed: str):
    bg, mid, ink = _PALETTES.get(kind, _PALETTES["product"])
    icon = _ICONS.get(kind, "🛍️")
    h = sum(ord(c) for c in seed)
    cx, cy = 80 + (h * 7) % 440, 80 + (h * 13) % 440
    svg = f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 600">
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="{bg}"/><stop offset="1" stop-color="{mid}"/></linearGradient></defs>
<rect width="600" height="600" fill="url(#g)"/>
<circle cx="{cx}" cy="{cy}" r="190" fill="#fff" opacity=".22"/><circle cx="{600 - cx}" cy="{600 - cy}" r="120" fill="{ink}" opacity=".08"/>
<text x="300" y="350" font-size="190" text-anchor="middle" opacity=".92">{icon}</text></svg>"""
    return Response(content=svg, media_type="image/svg+xml", headers={"Cache-Control": "public, max-age=86400"})
