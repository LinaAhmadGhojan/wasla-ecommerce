"""Catalog browsing: filters, facets, suggestions, trending, similar, compare (port of CatalogBrowseService)."""
from __future__ import annotations

from collections import Counter
from datetime import datetime

from sqlalchemy import and_, func, or_, select
from sqlalchemy.orm import Session, selectinload

from .. import config
from ..models import (
    Brand, Category, Collection, CollectionProduct, Product, ProductImage, ProductVariant, SearchQuery, Vendor, utcnow,
)
from ..utils import media_url
from .currency import CurrencyService
from .serializers import ser_product
from .sizes import size_rank


def _eff_price():
    return func.coalesce(Product.sale_price, Product.price)



def used_category_ids(db) -> set[int]:
    """Categories that hold active products, plus all of their ancestors (so empty branches are hidden)."""
    from sqlalchemy import select as _sel
    parents = dict(db.execute(_sel(Category.id, Category.parent_id)).all())
    used = {cid for (cid,) in db.execute(_sel(Product.category_id).where(Product.is_active.is_(True)).distinct()) if cid}
    out = set(used)
    for cid in used:
        while parents.get(cid):
            cid = parents[cid]
            out.add(cid)
    return out

class CatalogBrowse:
    def __init__(self, db: Session):
        self.db = db
        self.cur = CurrencyService(db)

    # ── query building ──
    def _base(self):
        return (
            select(Product)
            .options(selectinload(Product.vendor), selectinload(Product.category).selectinload(Category.parent),
                     selectinload(Product.brand))
            .where(Product.is_active.is_(True))
        )

    def category_tree_ids(self, category_id: int) -> list[int]:
        ids = {category_id}
        children = [c for (c,) in self.db.execute(select(Category.id).where(Category.parent_id == category_id))]
        ids.update(children)
        if children:
            ids.update(c for (c,) in self.db.execute(select(Category.id).where(Category.parent_id.in_(children))))
        return list(ids)

    def _scope(self, q, p: dict):
        section = p.get("section")
        if p.get("category_id"):
            q = q.where(Product.category_id.in_(self.category_tree_ids(int(p["category_id"]))))
        if p.get("subcategory_id"):
            q = q.where(Product.category_id.in_(self.category_tree_ids(int(p["subcategory_id"]))))
        if p.get("brand_id"):
            q = q.where(Product.brand_id == int(p["brand_id"]))
        store = p.get("store_id") or p.get("vendor_id")
        if store:
            q = q.where(Product.vendor_id == int(store))
        if p.get("collection_id"):
            q = q.where(Product.id.in_(select(CollectionProduct.product_id).where(
                CollectionProduct.collection_id == int(p["collection_id"]))))
        if section == "offers":
            q = q.where(Product.sale_price.is_not(None), Product.sale_price < Product.price)
        elif section == "flash":
            q = q.where(Product.is_flash_sale.is_(True), or_(Product.flash_ends_at.is_(None), Product.flash_ends_at > utcnow()))
        elif section == "recommended":
            q = q.where(Product.is_featured.is_(True))
        return q

    def _search(self, q, p: dict):
        term = (p.get("q") or "").strip()
        if not term:
            return q
        like = f"%{term}%"
        return q.where(or_(
            Product.name.like(like), Product.description.like(like), Product.keywords.like(like),
            Product.brand_id.in_(select(Brand.id).where(Brand.name.like(like))),
            Product.vendor_id.in_(select(Vendor.id).where(Vendor.store_name.like(like))),
            Product.category_id.in_(select(Category.id).where(Category.name.like(like))),
            Product.id.in_(select(ProductVariant.product_id).where(
                or_(ProductVariant.sku.like(like), ProductVariant.option_value.like(like)))),
        ))

    def _filters(self, q, p: dict):
        if p.get("min_price") not in (None, ""):
            q = q.where(_eff_price() >= float(p["min_price"]))
        if p.get("max_price") not in (None, ""):
            q = q.where(_eff_price() <= float(p["max_price"]))
        if p.get("rating") not in (None, ""):
            q = q.where(Product.rating >= float(p["rating"]))
        if _truthy(p.get("on_sale")) or _truthy(p.get("discount")):
            q = q.where(Product.sale_price.is_not(None), Product.sale_price < Product.price)
        if p.get("in_stock") or p.get("availability") == "in_stock":
            q = q.where(Product.id.in_(select(ProductVariant.product_id).where(ProductVariant.stock_qty > 0)))
        if p.get("gender"):
            q = q.where(Product.gender == p["gender"])
        if _truthy(p.get("fast_delivery")) or p.get("shipping") == "fast":
            q = q.where(Product.fast_delivery.is_(True))
        if p.get("color"):
            c = p["color"]
            q = q.where(Product.id.in_(select(ProductVariant.product_id).where(or_(
                ProductVariant.meta["color_name"].as_string() == c,
                ProductVariant.meta["color_key"].as_string() == c,
                ProductVariant.option_value.like(f"%{c}%")))))
        if p.get("size"):
            s = p["size"]
            q = q.where(Product.id.in_(select(ProductVariant.product_id).where(or_(
                ProductVariant.meta["size"].as_string() == s,
                ProductVariant.meta["size_key"].as_string() == s,
                ProductVariant.option_value == s))))
        for key in config.SPEC_KEYS:
            if p.get(key):
                q = q.where(Product.specs[key].as_string() == p[key])
        return q

    def _sort(self, q, p: dict):
        section, sort = p.get("section"), p.get("sort")
        if not sort:
            sort = {"bestsellers": "bestsellers", "most_viewed": "most_viewed", "top_rated": "top_rated",
                    "new": "newest", "flash": "discount", "offers": "discount", "recommended": "trending"}.get(section or "", "newest")
        if sort == "price_asc":
            return q.order_by(_eff_price().asc())
        if sort == "price_desc":
            return q.order_by(_eff_price().desc())
        if sort == "bestsellers":
            return q.order_by(Product.sales_count.desc(), Product.view_count.desc())
        if sort == "most_viewed":
            return q.order_by(Product.view_count.desc())
        if sort == "top_rated":
            return q.order_by(Product.rating.desc(), Product.total_reviews.desc())
        if sort == "discount":
            return q.order_by((Product.price - _eff_price()).desc())
        if sort == "trending":
            return q.order_by(Product.is_featured.desc(), Product.view_count.desc(), Product.created_at.desc())
        return q.order_by(Product.created_at.desc(), Product.id.desc())

    # ── public API ──
    def browse(self, p: dict) -> dict:
        if (p.get("q") or "").strip():
            self.record_search(p["q"])
        q = self._base()
        q = self._filters(self._search(self._scope(q, p), p), p)
        total = self.db.scalar(select(func.count()).select_from(q.order_by(None).subquery())) or 0
        per_page = min(48, max(8, int(p.get("per_page") or 16)))
        page = max(1, int(p.get("page") or 1))
        q = self._sort(q, p).limit(per_page).offset((page - 1) * per_page)
        rows = self.db.scalars(q).all()
        return {
            "data": [ser_product(self.db, r, self.cur) for r in rows],
            "meta": {
                "section": p.get("section"), "sort": p.get("sort") or "newest", "q": p.get("q"),
                "active_filters": self.active_filters(p),
                "current_page": page, "last_page": max(1, -(-total // per_page)), "per_page": per_page, "total": total,
            },
        }

    def active_filters(self, p: dict) -> dict:
        keys = ["category_id", "subcategory_id", "brand_id", "store_id", "vendor_id", "collection_id", "min_price",
                "max_price", "color", "size", "rating", "gender", *config.SPEC_KEYS, "section", "q", "sort"]
        out = {k: p[k] for k in keys if p.get(k) not in (None, "")}
        if _truthy(p.get("on_sale")) or _truthy(p.get("discount")):
            out["discount"] = True
        if _truthy(p.get("fast_delivery")):
            out["fast_delivery"] = True
        return out

    def record_search(self, term: str) -> None:
        term = term.strip()[:190]
        if len(term) < 1:
            return
        row = self.db.scalar(select(SearchQuery).where(SearchQuery.query == term))
        if row:
            row.hits += 1
            row.last_searched_at = utcnow()
        else:
            self.db.add(SearchQuery(query=term, hits=1, last_searched_at=utcnow()))
        self.db.commit()

    def profile_key(self, category: Category | None) -> str:
        if not category:
            return "default"
        hay = " ".join(filter(None, [category.slug, category.name,
                                     category.parent.slug if category.parent else "",
                                     category.parent.name if category.parent else ""])).lower()
        for key, prof in config.CATALOG_PROFILES.items():
            if key == "default":
                continue
            if any(n and n.lower() in hay for n in prof["match"]):
                return key
        return "default"

    def facets(self, p: dict) -> dict:
        category = self.db.get(Category, int(p["category_id"])) if p.get("category_id") else None
        profile_filters = config.CATALOG_PROFILES.get(self.profile_key(category), config.CATALOG_PROFILES["default"])["filters"]
        q = self._filters(self._search(self._scope(self._base(), p), p), p)
        ids = [i for (i,) in self.db.execute(q.with_only_columns(Product.id).order_by(None).limit(2000))]

        color_counter: Counter = Counter()
        size_counter: Counter = Counter()
        if ids:
            for meta, opt in self.db.execute(
                select(ProductVariant.meta, ProductVariant.option_value).where(ProductVariant.product_id.in_(ids)).limit(1500)
            ):
                m = meta or {}
                if m.get("color_name"):
                    color_counter[m["color_name"]] += 1
                s = m.get("size") or m.get("size_key") or opt
                if s and s != "default":
                    size_counter[str(s)] += 1
        colors = [{"value": k, "count": v} for k, v in color_counter.most_common(30)]
        sizes = sorted(({"value": k, "count": v} for k, v in size_counter.items()), key=lambda r: size_rank(r["value"]))[:40]

        brands, stores = [], []
        if ids:
            for b_id, name, cnt in self.db.execute(
                select(Brand.id, Brand.name, func.count(Product.id)).join(Product, Product.brand_id == Brand.id)
                .where(Product.id.in_(ids)).group_by(Brand.id, Brand.name).order_by(Brand.name)
            ):
                brands.append({"id": b_id, "name": name, "count": cnt})
            for v_id, name, cnt in self.db.execute(
                select(Vendor.id, Vendor.store_name, func.count(Product.id)).join(Product, Product.vendor_id == Vendor.id)
                .where(Product.id.in_(ids)).group_by(Vendor.id, Vendor.store_name).order_by(Vendor.store_name)
            ):
                stores.append({"id": v_id, "name": name, "count": cnt})

        lo, hi = (self.db.execute(select(func.min(_eff_price()), func.max(_eff_price())).where(Product.id.in_(ids))).one()
                  if ids else (0, 0))

        spec_facets: dict[str, list] = {}
        wanted = set(profile_filters) | set(config.CATALOG_COMMON_FILTERS)
        if ids:
            for key in config.SPEC_KEYS:
                if key not in wanted:
                    continue
                vals = Counter()
                for (s,) in self.db.execute(select(Product.specs).where(Product.id.in_(ids), Product.specs.is_not(None)).limit(500)):
                    if isinstance(s, dict) and s.get(key):
                        v = s[key]
                        vals[",".join(v) if isinstance(v, list) else str(v)] += 1
                if vals:
                    spec_facets[key] = [{"value": k, "count": c} for k, c in vals.most_common(20)]

        cats = self.db.scalars(
            select(Category).options(selectinload(Category.children)).where(Category.is_active.is_(True), Category.parent_id.is_(None)).order_by(Category.name)
        ).all()
        used = used_category_ids(self.db)
        categories = [{
            "id": c.id, "name": c.name, "slug": c.slug, "icon": c.icon, "parent_id": c.parent_id, "image": media_url(c.image),
            "children": [{"id": ch.id, "name": ch.name, "slug": ch.slug, "icon": ch.icon, "parent_id": ch.parent_id}
                         for ch in sorted(c.children, key=lambda x: x.name) if ch.is_active and ch.id in used],
        } for c in cats if c.id in used or any(ch.id in used for ch in c.children)]  # hide empty categories
        collections = [{"id": c.id, "name": c.name, "slug": c.slug, "image": media_url(c.image)} for c in self.db.scalars(
            select(Collection).where(Collection.is_active.is_(True)).order_by(Collection.sort_order, Collection.name))]
        return {
            "profile": self.profile_key(category),
            "available_filters": list(dict.fromkeys([*config.CATALOG_COMMON_FILTERS, *profile_filters])),
            "labels": config.CATALOG_FILTER_LABELS, "categories": categories, "collections": collections,
            "brands": brands, "stores": stores, "colors": colors, "sizes": sizes, "specs": spec_facets,
            "price": {"min": float(lo or 0), "max": float(hi or 0)},
            "genders": [{"value": "women", "label": "نساء"}, {"value": "men", "label": "رجال"},
                        {"value": "kids", "label": "أطفال"}, {"value": "unisex", "label": "للجميع"}],
            "sorts": config.CATALOG_SORTS, "sections": config.CATALOG_SECTIONS,
        }

    def suggestions(self, q: str, limit: int = 10) -> dict:
        q = q.strip()
        if not q:
            return {"suggestions": [], "products": [], "brands": [], "categories": [], "stores": []}
        lower = q.lower()
        phrases: list[str] = []
        for prefix, lst in config.SUGGESTION_PREFIXES.items():
            if lower.startswith(prefix.lower()) or prefix.lower() in lower:
                phrases += [ph for ph in lst if lower in ph.lower()]
        if " " not in q and len(q) >= 3:
            phrases += [f"{q} {s}" for s in ("Dress", "Maxi Dress", "Evening Dress", "Summer Dress", "Shirt", "Sneakers", "Bag")]
        like = f"%{q}%"
        names = [n for (n,) in self.db.execute(
            select(Product.name).where(Product.is_active.is_(True), Product.name.like(like)).order_by(Product.view_count.desc()).limit(limit))]
        phrases = list(dict.fromkeys(phrases + names))[:limit]
        products = self.db.scalars(
            select(Product).options(selectinload(Product.brand), selectinload(Product.vendor)).where(
                Product.is_active.is_(True),
                or_(Product.name.like(like), Product.keywords.like(like),
                    Product.id.in_(select(ProductVariant.product_id).where(ProductVariant.sku.like(like))),
                    Product.brand_id.in_(select(Brand.id).where(Brand.name.like(like)))),
            ).order_by(Product.is_featured.desc()).limit(6)
        ).all()
        kinds = {p.id: p for p in products}
        return {
            "suggestions": phrases,
            "products": [{"id": p.id, "name": p.name, "image": media_url(p.image), "price": float(p.price),
                          "sale_price": float(p.sale_price) if p.sale_price is not None else None,
                          "price_syp": self.cur.customer_syp(float(p.price), "product"),
                          "sale_price_syp": self.cur.customer_syp(float(p.sale_price), "product") if p.sale_price is not None else None,
                          "brand_id": p.brand_id, "vendor_id": p.vendor_id} for p in kinds.values()],
            "brands": [{"id": b.id, "name": b.name, "slug": b.slug} for b in self.db.scalars(select(Brand).where(Brand.name.like(like)).limit(5))],
            "categories": [{"id": c.id, "name": c.name, "slug": c.slug} for c in self.db.scalars(
                select(Category).where(Category.is_active.is_(True), Category.name.like(like)).limit(5))],
            "stores": [{"id": v.id, "store_name": v.store_name} for v in self.db.scalars(select(Vendor).where(Vendor.store_name.like(like)).limit(5))],
        }

    def trending(self, limit: int = 10) -> list[dict]:
        rows = self.db.scalars(select(SearchQuery).order_by(SearchQuery.hits.desc(), SearchQuery.last_searched_at.desc()).limit(limit)).all()
        return [{"query": r.query, "hits": r.hits} for r in rows]

    def similar(self, product: Product, limit: int = 8) -> list[dict]:
        conds = [Product.category_id == product.category_id] if product.category_id else []
        if product.brand_id:
            conds.append(Product.brand_id == product.brand_id)
        if not conds:
            return []
        rows = self.db.scalars(
            self._base().where(Product.id != product.id, or_(*conds)).order_by(Product.rating.desc(), Product.view_count.desc()).limit(limit)
        ).all()
        return [ser_product(self.db, r, self.cur) for r in rows]

    def compare(self, ids: list[int]) -> dict:
        ids = list(dict.fromkeys(i for i in ids if i))[:4]
        rows = {p.id: p for p in self.db.scalars(
            select(Product).options(selectinload(Product.vendor), selectinload(Product.category).selectinload(Category.parent),
                                    selectinload(Product.brand), selectinload(Product.variants), selectinload(Product.images))
            .where(Product.is_active.is_(True), Product.id.in_(ids)))}
        ordered = [rows[i] for i in ids if i in rows]
        spec = [("price", "السعر"), ("sale_price", "سعر العرض"), ("rating", "التقييم"), ("reviews", "عدد التقييمات"),
                ("brand", "البراند"), ("store", "المتجر"), ("category", "التصنيف"), ("material", "المادة"),
                ("colors", "الألوان"), ("sizes", "المقاسات"), ("gender", "الجنس"), ("fast_delivery", "توصيل سريع"),
                ("flash", "Flash Sale")]
        matrix = [{"key": k, "label": lbl, "values": [self._cell(p, k) for p in ordered]} for k, lbl in spec]
        return {"products": [ser_product(self.db, p, self.cur, detail=True) for p in ordered], "rows": matrix}

    def _cell(self, p: Product, key: str) -> str:
        specs = p.specs if isinstance(p.specs, dict) else {}
        if key == "price":
            return self.cur.format_syp(self.cur.customer_syp(float(p.price)))
        if key == "sale_price":
            return self.cur.format_syp(self.cur.customer_syp(float(p.sale_price))) if p.sale_price is not None else "—"
        if key == "rating":
            return str(p.rating or 0)
        if key == "reviews":
            return str(p.total_reviews or 0)
        if key == "brand":
            return p.brand.name if p.brand else "—"
        if key == "store":
            return p.vendor.store_name if p.vendor else "—"
        if key == "category":
            return p.category.name if p.category else "—"
        if key == "material":
            return str(specs.get("material") or "—")
        if key == "colors":
            names = list(dict.fromkeys((v.meta or {}).get("color_name") for v in p.variants if (v.meta or {}).get("color_name")))
            return "، ".join(names) or "—"
        if key == "sizes":
            names = list(dict.fromkeys(str((v.meta or {}).get("size") or (v.meta or {}).get("size_key") or v.option_value) for v in p.variants
                                       if (v.meta or {}).get("size") or (v.meta or {}).get("size_key") or v.option_value))
            return "، ".join(sorted(names, key=size_rank)) or "—"
        if key == "gender":
            return p.gender or "—"
        if key == "fast_delivery":
            return "نعم" if p.fast_delivery else "لا"
        if key == "flash":
            return "نعم" if p.is_flash_sale else "لا"
        return "—"


def _truthy(v) -> bool:
    return str(v).lower() in ("1", "true", "yes", "on") if v is not None else False
