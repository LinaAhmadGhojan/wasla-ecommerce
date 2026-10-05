"""External shopping ("buy from anywhere"): pricing engine, SHEIN catalog, URL parser, mock platform browser."""
from __future__ import annotations

import json
import re
from functools import lru_cache
from pathlib import Path
from urllib.parse import parse_qs, quote, urlparse

import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import config
from ..config import BASE_DIR, settings
from ..models import ExternalPlatform, ExternalProduct, utcnow
from ..utils import validation_error
from .currency import CurrencyService

WEB_PUBLIC = BASE_DIR.parent / "web" / "public"
CATALOG_PATH = Path(__file__).resolve().parent.parent / "data" / "shein-catalog.json"


# ───────────────────────────── pricing ─────────────────────────────
def to_aed(amount: float, currency: str) -> float:
    return round(amount * config.RATES_TO_AED.get(currency.upper(), config.RATES_TO_AED["USD"]), 2)


def quote_price(db: Session, original: float, currency: str, markup_rate: float = 15.0,
                service_fee: float = 10.0, shipping: float = 15.0) -> dict:
    cur = CurrencyService(db)
    aed = to_aed(original, currency)
    markup = round(aed * (markup_rate / 100), 2)
    wasla_price = round(aed + markup, 2)
    total = round(wasla_price + shipping + service_fee, 2)
    rate = cur.rate
    return {
        "currency": "AED", "country": "AE", "original_price": round(original, 2), "original_currency": currency.upper(),
        "original_price_aed": aed, "exchange_rate": config.RATES_TO_AED.get(currency.upper(), config.RATES_TO_AED["USD"]),
        "markup_rate": markup_rate, "markup_amount": markup, "wasla_price": wasla_price,
        "shipping": round(shipping, 2), "service_fee": round(service_fee, 2), "total": total,
        "customer_currency": "SYP", "aed_to_syp": rate, "total_syp": cur.aed_to_syp(total, rate),
        "wasla_price_syp": cur.aed_to_syp(wasla_price, rate), "shipping_syp": cur.aed_to_syp(shipping, rate),
        "service_fee_syp": cur.aed_to_syp(service_fee, rate),
    }


# ───────────────────────────── SHEIN catalog ─────────────────────────────
@lru_cache(maxsize=1)
def shein_products() -> list[dict]:
    if not CATALOG_PATH.is_file():
        return []
    return json.loads(CATALOG_PATH.read_text(encoding="utf-8")).get("products", [])


def parse_shein_url(url: str) -> dict:
    goods = None
    m = re.search(r"-p-(\d+)(?:\.html)?", url, re.I) or re.search(r"[?&]goods[_-]?id=(\d+)", url, re.I)
    if m:
        goods = m.group(1)
    q = parse_qs(urlparse(url).query)
    sku = (q.get("sku") or q.get("sku_code") or q.get("goods_sn") or [""])[0].strip() or None
    main_attr = (q.get("main_attr") or [""])[0].strip() or None
    attr_id = None
    if main_attr:
        mm = re.search(r"(?:^|_)(\d+)$", main_attr)
        attr_id = mm.group(1) if mm else None
    return {"goods_id": goods, "sku": sku, "main_attr": main_attr, "attr_id": attr_id}


def expand_skus(p: dict) -> list[dict]:
    if p.get("skus"):
        return p["skus"]
    default_sku, default_color, default_size = p.get("default_sku", ""), p.get("default_color", ""), p.get("default_size", "")
    base = float(p.get("base_price", 18.5))
    out = []
    for ci, c in enumerate(p.get("colors", [])):
        for si, s in enumerate(p.get("sizes", [])):
            is_default = c["key"] == default_color and s["key"] == default_size and default_sku
            out.append({"sku": default_sku if is_default else f"sa25010223485{ci:02d}{si:02d}",
                        "color": c["key"], "size": s["key"], "price": round(base + si * 0.5, 2)})
    return out


def color_by_key(p: dict, key: str) -> dict | None:
    return next((c for c in p.get("colors", []) if c.get("key") == key), None)


def resolved_images(p: dict, color: dict) -> list[str]:
    """Prefer local, optimised images (Next.js /public); otherwise fall back to the catalog URL list."""
    goods, key = str(p.get("goods_id", "")), color.get("key", "")
    out = [u for u in color.get("images", []) if u.startswith("/") and (WEB_PUBLIC / u.lstrip("/")).is_file()]
    if out:
        return out
    for folder in (WEB_PUBLIC / "products" / "shein" / goods / key, WEB_PUBLIC / "products" / "269" / key):
        if folder.is_dir():
            files = sorted(f.name for f in folder.iterdir() if f.suffix == ".webp")
            if files:
                base = "/" + folder.relative_to(WEB_PUBLIC).as_posix()
                return [f"{base}/{f}" for f in files]
    return list(color.get("images", []))


def find_shein_by_goods(goods_id: str | None) -> dict | None:
    return next((p for p in shein_products() if goods_id and str(p.get("goods_id")) == str(goods_id)), None)


def find_shein_by_sku(sku: str | None) -> dict | None:
    if not sku:
        return None
    for p in shein_products():
        for r in expand_skus(p):
            if r["sku"].lower() == sku.lower():
                return p
    return None


# ───────────────────────────── import engine ─────────────────────────────
def detect_platform(db: Session, url: str) -> ExternalPlatform | None:
    host = (urlparse(url).hostname or "").lower()
    table = {"shein": ["shein.com", "shein"], "trendyol": ["trendyol.com", "trendyol"], "temu": ["temu.com", "temu"],
             "noon": ["noon.com", "noon"], "amazon": ["amazon.", "amzn."]}
    for slug, needles in table.items():
        if any(n in host for n in needles):
            return db.scalar(select(ExternalPlatform).where(ExternalPlatform.slug == slug, ExternalPlatform.is_active.is_(True)))
    return None


def platform_payload(p: ExternalPlatform | None) -> dict | None:
    if not p:
        return None
    return {"id": p.id, "name": p.name, "slug": p.slug, "logo": p.logo, "website": p.website,
            "currency": p.currency, "country": p.country}


def _meta(html: str, prop: str) -> str | None:
    for pat in (rf'property=["\']{re.escape(prop)}["\']\s+content=["\']([^"\']+)["\']',
                rf'content=["\']([^"\']+)["\']\s+property=["\']{re.escape(prop)}["\']',
                rf'name=["\']{re.escape(prop)}["\']\s+content=["\']([^"\']+)["\']'):
        m = re.search(pat, html, re.I)
        if m:
            return m.group(1).strip()
    return None


def _structured_price(html: str) -> tuple[float | None, str | None]:
    for block in re.findall(r'<script[^>]+type=["\']application/ld\+json["\'][^>]*>(.*?)</script>', html, re.I | re.S):
        try:
            data = json.loads(block.strip())
        except Exception:  # noqa: BLE001
            continue
        nodes = data.get("@graph") if isinstance(data, dict) and "@graph" in data else (data if isinstance(data, list) else [data])
        for n in nodes:
            if not isinstance(n, dict):
                continue
            t = n.get("@type")
            if t == "Product" or (isinstance(t, list) and "Product" in t):
                offers = n.get("offers")
                offers = offers[0] if isinstance(offers, list) and offers else offers
                if isinstance(offers, dict):
                    price = offers.get("price") or (offers.get("priceSpecification") or {}).get("price")
                    try:
                        return float(price), offers.get("priceCurrency")
                    except (TypeError, ValueError):
                        pass
    price = _meta(html, "og:price:amount") or _meta(html, "product:price:amount")
    cur = _meta(html, "og:price:currency") or _meta(html, "product:price:currency")
    try:
        return (float(price), cur) if price else (None, None)
    except ValueError:
        return None, None


def _try_url_parser(url: str) -> dict:
    try:
        r = httpx.get(url, timeout=4, follow_redirects=True,
                      headers={"User-Agent": "WaslaBot/1.0 (+https://wasla.local; product-preview)", "Accept": "text/html,application/xhtml+xml"})
        eff = str(r.url).lower()
        if not r.is_success or any(x in eff for x in ("risk/challenge", "captcha", "/login")):
            return {"fetched": False}
        html = r.text
        price, currency = _structured_price(html)
        title = _meta(html, "og:title")
        if not title and price is None:
            return {"fetched": False}
        if not title:
            m = re.search(r"<title[^>]*>(.*?)</title>", html, re.I | re.S)
            title = re.sub(r"<[^>]+>", "", m.group(1)).strip() if m else None
        return {"fetched": True, "name": title, "description": _meta(html, "og:description"),
                "image": _meta(html, "og:image"), "price": price, "currency": currency}
    except Exception:  # noqa: BLE001
        return {"fetched": False}


def _guess_name(url: str) -> str | None:
    path = (urlparse(url).path or "").strip("/")
    if not path:
        return None
    seg = path.rsplit("/", 1)[-1]
    seg = re.sub(r"\.(html?|php).*$", "", seg, flags=re.I)
    seg = re.sub(r"-p-\d+$", "", seg, flags=re.I)
    seg = re.sub(r"\s+", " ", seg.replace("-", " ").replace("_", " ")).strip()
    return seg.title() if len(seg) >= 3 else None


def _estimate_price(platform: ExternalPlatform | None) -> float:
    return {"shein": 18.0, "temu": 18.0, "trendyol": 25.0, "noon": 45.0, "amazon": 35.0}.get(platform.slug if platform else "", 20.0)


def placeholder_url(seed: str, kind: str = "product") -> str:
    return f"/api/placeholder/{kind}/{quote(re.sub(r'[^a-z0-9-]+', '-', seed.lower()).strip('-')[:40] or 'item')}.svg"


def preview_external(db: Session, url: str, manual: dict | None = None) -> dict:
    manual = manual or {}
    platform = detect_platform(db, url)
    markup = float(platform.markup_rate) if platform else 15.0
    catalog_preview = _try_shein_catalog(db, url, manual, platform, markup)
    if catalog_preview:
        return catalog_preview
    name_m = (manual.get("name") or "").strip()
    price_m = manual.get("price")
    try:
        price_val = float(price_m) if price_m not in (None, "") else None
    except (TypeError, ValueError):
        price_val = None
    has_override = bool(name_m) or (price_val is not None and price_val > 0)
    parsed = {"fetched": False} if has_override else _try_url_parser(url)
    level = "manual_confirmed" if has_override else ("url_parser" if parsed["fetched"] else "manual")
    name = name_m or parsed.get("name") or _guess_name(url) or "External product"
    currency = (manual.get("currency") or "").strip() or parsed.get("currency") or (platform.currency if platform else "USD")
    original = price_val if price_val and price_val > 0 else (parsed.get("price") or _estimate_price(platform))
    image = (manual.get("image") or "").strip() or parsed.get("image") or placeholder_url(name)
    quote_ = quote_price(db, float(original), currency, markup)
    status = "manual_confirmed" if has_override else ("preview_ready" if parsed["fetched"] else "estimated_preview")
    ext = None
    if platform:
        ext = db.scalar(select(ExternalProduct).where(ExternalProduct.platform_id == platform.id, ExternalProduct.external_url == url))
        if not ext:
            ext = ExternalProduct(platform_id=platform.id, external_url=url)
            db.add(ext)
        ext.name, ext.description, ext.image = name, parsed.get("description"), image
        ext.original_price, ext.currency = quote_["original_price"], quote_["original_currency"]
        ext.status = "pending" if status == "estimated_preview" else "fetched"
        ext.last_synced_at = None if status == "estimated_preview" else utcnow()
        db.commit()
    messages = {
        "preview_ready": "Product details were partially imported. Prices below are converted to AED (UAE).",
        "manual_confirmed": "Using the name/price you confirmed from the store page. Price below converted to AED.",
        "estimated_preview": ("Could not auto-fetch this product from the store (no public API, or the site blocked our request with a bot-check). "
                              "Open the product page yourself and enter the real name/price below so we can give you an accurate quote — "
                              "or add it as-is and our team will confirm the final price."),
    }
    return {
        "status": status, "import_level": level, "needs_manual_confirmation": status == "estimated_preview",
        "message": messages[status], "platform": platform_payload(platform),
        "product": {
            "external_product_id": ext.id if ext else None, "name": name,
            "description": parsed.get("description") or f"Product from {platform.name if platform else 'external store'}",
            "image": image, "external_url": url, "availability": "unknown", "variants": [], "colors": [], "sizes": [],
            "gallery": [image], "selected": None,
        },
        "quote": quote_,
        "api_note": ("SHEIN/Temu/Noon/Trendyol have no free public product API. Amazon has affiliate APIs with approval. "
                     "Official/affiliate adapters can be plugged into this engine later without changing checkout."),
    }


def _resolve_sku(catalog: dict, manual: dict, parsed: dict, hint: str | None) -> dict:
    color_hint, size_hint = (manual.get("color") or "").strip(), (manual.get("size") or "").strip()
    rows = expand_skus(catalog)
    if hint:
        row = next((r for r in rows if r["sku"].lower() == hint.lower()), None)
        if row:
            return row
    if color_hint and size_hint:
        row = next((r for r in rows if r["color"] == color_hint and r["size"] == size_hint), None)
        if row:
            return row
    by_attr = next((c for c in catalog.get("colors", []) if parsed.get("attr_id") and str(c.get("attr_id")) == str(parsed["attr_id"])), None)
    color_key = color_hint or (by_attr or {}).get("key") or catalog.get("default_color") or (catalog["colors"][0]["key"] if catalog.get("colors") else None)
    default_row = next((r for r in rows if r["sku"] == catalog.get("default_sku")), None)
    size_key = size_hint or (default_row["size"] if default_row and default_row["color"] == color_key else (catalog["sizes"][0]["key"] if catalog.get("sizes") else None))
    row = next((r for r in rows if r["color"] == color_key and r["size"] == size_key), None)
    return row or default_row or (rows[0] if rows else {"sku": "", "color": "", "size": "", "price": 0})


def _try_shein_catalog(db: Session, url: str, manual: dict, platform: ExternalPlatform | None, markup: float) -> dict | None:
    parsed = parse_shein_url(url)
    hint = (manual.get("sku") or "").strip() or parsed["sku"]
    catalog = find_shein_by_goods(parsed["goods_id"]) or find_shein_by_sku(hint)
    if not catalog:
        return None
    row = _resolve_sku(catalog, manual, parsed, hint)
    color = color_by_key(catalog, row["color"]) or (catalog["colors"][0] if catalog.get("colors") else None)
    gallery = resolved_images(catalog, color) if color else []
    image = (manual.get("image") or "").strip() or (gallery[0] if gallery else None)
    currency = (manual.get("currency") or "").strip() or catalog.get("currency", "AED")
    try:
        mp = float(manual.get("price")) if manual.get("price") not in (None, "") else None
    except (TypeError, ValueError):
        mp = None
    original = mp if mp and mp > 0 else float(row["price"])
    quote_ = quote_price(db, original, currency, markup)
    sizes = {s["key"]: s["name"] for s in catalog.get("sizes", [])}
    colors_payload = []
    for c in catalog.get("colors", []):
        imgs = resolved_images(catalog, c)
        colors_payload.append({"key": c["key"], "name": c["name"], "hex": c.get("hex"), "attr_id": c.get("attr_id"),
                               "thumbnail": imgs[0] if imgs else None, "images": imgs})
    variants = []
    for r in expand_skus(catalog):
        rc = color_by_key(catalog, r["color"])
        imgs = resolved_images(catalog, rc) if rc else []
        variants.append({"sku": r["sku"], "color": r["color"], "color_name": rc["name"] if rc else r["color"],
                         "size": r["size"], "size_name": sizes.get(r["size"], r["size"]), "price": float(r["price"]),
                         "image": imgs[0] if imgs else None,
                         "quote": quote_price(db, float(r["price"]), currency, markup)})
    ext = None
    if platform:
        ext_url = catalog.get("url") or url
        ext = db.scalar(select(ExternalProduct).where(ExternalProduct.platform_id == platform.id, ExternalProduct.external_url == ext_url))
        if not ext:
            ext = ExternalProduct(platform_id=platform.id, external_url=ext_url)
            db.add(ext)
        ext.external_id, ext.name, ext.description = str(catalog["goods_id"]), catalog["name"], catalog.get("description")
        ext.image, ext.original_price, ext.currency = image, quote_["original_price"], quote_["original_currency"]
        ext.status, ext.last_synced_at = "fetched", utcnow()
        db.commit()
    return {
        "status": "catalog_ready", "import_level": "local_catalog", "needs_manual_confirmation": False,
        "message": "تم تحميل المنتج من كتالوج وصلة: اختاري اللون والمقاس — كل لون له صوره وكل SKU له سعره.",
        "platform": platform_payload(platform),
        "product": {
            "external_product_id": ext.id if ext else None, "name": catalog["name"],
            "description": catalog.get("description") or catalog.get("name_en"), "image": image,
            "external_url": catalog.get("url") or url, "availability": "in_stock", "goods_id": str(catalog["goods_id"]),
            "variants": variants, "colors": colors_payload,
            "sizes": [{"key": s["key"], "name": s["name"]} for s in catalog.get("sizes", [])], "gallery": gallery,
            "selected": {"sku": row["sku"], "color": row["color"], "color_name": color["name"] if color else row["color"],
                         "color_hex": color.get("hex") if color else None, "size": row["size"],
                         "size_name": sizes.get(row["size"], row["size"]),
                         "attr_id": (color or {}).get("attr_id") or parsed["attr_id"]},
        },
        "quote": quote_, "api_note": f"Matched local SHEIN catalog JSON (goods_id {catalog['goods_id']}).",
    }


# ───────────────────────────── platform browsing (mock driver) ─────────────────────────────
def search_url(platform: str, query: str) -> str:
    q = quote(query.strip() or platform, safe="")
    return {
        "shein": f"https://ar.shein.com/pdsearch/{q}/", "amazon": f"https://www.amazon.ae/s?k={q}",
        "noon": f"https://www.noon.com/uae-en/search/?q={q}", "trendyol": f"https://www.trendyol.com/sr?q={q}",
        "temu": f"https://www.temu.com/search_result.html?search_key={q}",
    }.get(platform, f"https://www.google.com/search?q={q}")


WEBSITES = {"shein": "https://www.shein.com", "trendyol": "https://www.trendyol.com", "temu": "https://www.temu.com",
            "noon": "https://www.noon.com/uae-en", "amazon": "https://www.amazon.ae"}

_TREE = [
    ("women", "Women", "نساء", [("women-dresses", "Dresses", "فساتين"), ("women-tops", "Tops", "توبات"),
                                 ("women-shoes", "Shoes", "أحذية"), ("women-bags", "Bags", "حقائب")]),
    ("men", "Men", "رجال", [("men-tshirts", "T-Shirts", "تيشيرتات"), ("men-pants", "Pants", "بناطيل"), ("men-shoes", "Shoes", "أحذية")]),
    ("beauty", "Beauty", "تجميل", [("beauty-makeup", "Makeup", "مكياج"), ("beauty-skincare", "Skincare", "عناية")]),
    ("home", "Home", "المنزل", [("home-decor", "Decor", "ديكور")]),
]
_DEFS = [
    ("women-dresses", "women", "Summer Floral Dress", "فستان صيفي منقوش", 79), ("women-dresses", "women", "Evening Satin Dress", "فستان سهرة ساتان", 149),
    ("women-dresses", "women", "Casual Midi Dress", "فستان كاجوال ميدي", 89), ("women-tops", "women", "Linen Blouse", "بلوزة كتان", 59),
    ("women-tops", "women", "Crop Top", "كروب توب", 39), ("women-shoes", "women", "White Sneakers", "سنيكرز أبيض", 129),
    ("women-shoes", "women", "Heeled Sandals", "صندل كعب", 99), ("women-bags", "women", "Crossbody Bag", "حقيبة كروس", 119),
    ("women-bags", "women", "Mini Shoulder Bag", "حقيبة كتف صغيرة", 95), ("men-tshirts", "men", "Basic Cotton Tee", "تيشيرت قطن أساسي", 45),
    ("men-tshirts", "men", "Graphic Oversized Tee", "تيشيرت أوفر سايز", 55), ("men-pants", "men", "Slim Fit Jeans", "جينز سليم", 139),
    ("men-pants", "men", "Cargo Pants", "بنطلون كارغو", 109), ("men-shoes", "men", "Running Sneakers", "سنيكرز رياضي", 159),
    ("men-shoes", "men", "Leather Loafers", "حذاء لوفر جلد", 189), ("beauty-makeup", "beauty", "Matte Lipstick", "أحمر شفاه مطفي", 35),
    ("beauty-makeup", "beauty", "Volume Mascara", "ماسكارا", 42), ("beauty-skincare", "beauty", "Vitamin C Serum", "سيروم فيتامين سي", 68),
    ("home-decor", "home", "Scented Candle Set", "طقم شموع معطرة", 49), ("home-decor", "home", "Ceramic Vase", "مزهرية سيراميك", 75),
]


def _mock_catalog(slug: str) -> list[dict]:
    brand = slug.upper()
    out = []
    for i, (cat, parent, name, name_ar, price) in enumerate(_DEFS):
        pid = f"{slug}-{i + 1}"
        img = placeholder_url(f"{slug}-{name}", cat.split("-")[0])
        out.append({
            "id": pid, "category_id": cat, "parent_category_id": parent, "name": f"{brand} {name}", "name_ar": name_ar,
            "description": f"{name_ar} من {brand} عبر وصلة — توصيل الإمارات.", "price": price,
            "original_price": round(price * 1.25, 2), "currency": "AED", "rating": round(3.8 + ((i % 12) / 10), 1),
            "image": img, "images": [img, placeholder_url(f"{slug}-{name}-b", cat.split('-')[0])],
            "variants": [{"option_name": "Size", "option_value": s} for s in ("S", "M", "L", "XL")],
            "colors": ["Black", "Beige", "White"],
        })
    return out


def browse_categories(slug: str) -> list[dict]:
    return [{
        "id": cid, "name": n, "name_ar": ar, "image": placeholder_url(f"{slug}-{cid}", cid), "parent_id": None,
        "children": [{"id": c[0], "name": c[1], "name_ar": c[2], "image": placeholder_url(f"{slug}-{c[0]}", cid), "parent_id": cid}
                     for c in children],
    } for cid, n, ar, children in _TREE]


def _list_item(slug: str, p: dict) -> dict:
    return {"id": p["id"], "platform": slug, "name": p["name"], "name_ar": p["name_ar"], "image": p["image"],
            "price": p["price"], "currency": "AED", "original_price": p["original_price"], "rating": p["rating"],
            "category_id": p["category_id"], "external_url": search_url(slug, p["name"]), "is_demo": True}


def browse_products(slug: str, category: str | None, query: str | None, page: int) -> dict:
    items = _mock_catalog(slug)
    if category:
        items = [p for p in items if p["category_id"] == category or p["parent_category_id"] == category]
    if query:
        ql = query.lower()
        items = [p for p in items if ql in (p["name"] + " " + p["name_ar"]).lower()]
    per, total = 12, len(items)
    last = max(1, -(-total // per))
    page = max(1, min(page, last))
    return {"data": [_list_item(slug, p) for p in items[(page - 1) * per: page * per]],
            "meta": {"page": page, "per_page": per, "total": total, "last_page": last, "driver": settings.external_catalog_driver}}


def browse_product(slug: str, pid: str) -> dict | None:
    p = next((x for x in _mock_catalog(slug) if x["id"] == pid), None)
    if not p:
        return None
    return {**_list_item(slug, p), "description": p["description"], "images": p["images"], "variants": p["variants"],
            "colors": p["colors"], "availability": "available", "source_website": WEBSITES.get(slug, "https://example.com")}


def assert_platform(db: Session, slug: str) -> ExternalPlatform:
    p = db.scalar(select(ExternalPlatform).where(ExternalPlatform.slug == slug, ExternalPlatform.is_active.is_(True)))
    if not p:
        raise validation_error(platform=f"Unknown or inactive platform [{slug}]")
    return p
