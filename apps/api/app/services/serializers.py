"""JSON shapes shared by routers (kept close to the Eloquent `toArray()` output the original UI consumed)."""
from __future__ import annotations

from sqlalchemy.orm import Session

from ..models import (
    Address, Brand, Category, Order, OrderItem, Payment, Product, ProductImage, ProductVariant, User, Vendor,
)
from ..utils import iso, media_url
from . import delivery as dl
from .currency import CurrencyService
from .returns import ReturnExchangePolicy
from .sizes import size_rank
from .whatsapp import pricing_kind



SPEC_LABELS = {"material": "المادة", "occasion": "المناسبة", "style": "النمط", "pattern": "النقشة", "color": "اللون"}


def spec_rows(specs) -> list[dict]:
    """Specs are stored either as [{label,value}] or as a plain {key: value} dict — the API always returns the list form."""
    if isinstance(specs, dict):
        return [{"label": SPEC_LABELS.get(k, k), "value": str(v)} for k, v in specs.items() if v not in (None, "")]
    if isinstance(specs, list):
        return [r for r in specs if isinstance(r, dict) and (r.get("label") or r.get("value"))]
    return []

def ser_vendor(v: Vendor | None, brief: bool = False) -> dict | None:
    if not v:
        return None
    out = {"id": v.id, "store_name": v.store_name, "slug": v.slug, "logo": media_url(v.logo)}
    if not brief:
        out.update(description=v.description, banner=media_url(v.banner), status=v.status, is_open=v.is_open,
                   is_verified=v.is_verified, is_featured=v.is_featured, area=v.area)
    return out


def ser_category(c: Category | None, with_parent: bool = True) -> dict | None:
    if not c:
        return None
    out = {"id": c.id, "name": c.name, "slug": c.slug, "icon": c.icon, "parent_id": c.parent_id,
           "image": media_url(c.image), "is_active": c.is_active}
    if with_parent:
        out["parent"] = ser_category(c.parent, with_parent=False) if c.parent else None
    return out


def ser_brand(b: Brand | None) -> dict | None:
    if not b:
        return None
    return {"id": b.id, "name": b.name, "slug": b.slug, "logo": media_url(b.logo), "description": b.description}


def ser_variant(v: ProductVariant) -> dict:
    return {
        "id": v.id, "product_id": v.product_id, "sku": v.sku, "option_name": v.option_name,
        "option_value": v.option_value, "price": float(v.price),
        "sale_price": float(v.sale_price) if v.sale_price is not None else None,
        "stock_qty": int(v.stock_qty), "metadata": v.meta or {},
    }


def ser_image(i: ProductImage) -> dict:
    return {"id": i.id, "color_key": i.color_key, "color_name": i.color_name, "path": i.path,
            "url": media_url(i.path), "sort_order": i.sort_order, "is_primary": i.is_primary}


def color_catalog(p: Product) -> list[dict]:
    """Group images + size/price SKUs by colour (port of Product::colorCatalog)."""
    groups: dict[str, dict] = {}
    for im in p.images:
        key = im.color_key or "default"
        g = groups.setdefault(key, {"key": key, "name": im.color_name or key, "hex": None, "images": [], "sizes": []})
        g["images"].append(ser_image(im))
        if im.color_name:
            g["name"] = im.color_name
    for v in p.variants:
        m = v.meta or {}
        key = str(m.get("color_key") or "") or "default"
        g = groups.setdefault(key, {"key": key, "name": m.get("color_name") or v.option_value or key,
                                    "hex": m.get("color_hex"), "images": [], "sizes": []})
        g["hex"] = g["hex"] or m.get("color_hex")
        g["name"] = m.get("color_name") or g["name"]
        g["sizes"].append({
            "variant": ser_variant(v), "size_key": str(m.get("size_key") or m.get("size") or "default"),
            "size_name": str(m.get("size") or m.get("size_key") or v.option_value or "—"),
        })
    for g in groups.values():
        g["sizes"].sort(key=lambda s: size_rank(s["size_name"]))
    return list(groups.values())


def ser_product(db: Session, p: Product, cur: CurrencyService | None = None, *, detail: bool = False,
                policy: ReturnExchangePolicy | None = None) -> dict:
    cur = cur or CurrencyService(db)
    kind = pricing_kind(p)
    policy = policy or ReturnExchangePolicy(db)
    pol = policy.product_policy(p)
    out = {
        "id": p.id, "vendor_id": p.vendor_id, "category_id": p.category_id, "brand_id": p.brand_id,
        "name": p.name, "slug": p.slug, "image": media_url(p.image),
        "price": float(p.price), "sale_price": float(p.sale_price) if p.sale_price is not None else None,
        "price_syp": cur.customer_syp(float(p.price), kind),
        "sale_price_syp": cur.customer_syp(float(p.sale_price), kind) if p.sale_price is not None else None,
        "pricing_kind": kind, "pricing_type": p.pricing_type, "return_policy_label": pol["label"],
        "is_featured": p.is_featured, "is_flash_sale": p.is_flash_sale, "flash_ends_at": iso(p.flash_ends_at),
        "gender": p.gender, "fast_delivery": p.fast_delivery, "is_active": p.is_active,
        "rating": p.rating, "total_reviews": p.total_reviews, "view_count": p.view_count, "sales_count": p.sales_count,
        "created_at": iso(p.created_at),
        "vendor": ser_vendor(p.vendor, brief=True), "category": ser_category(p.category), "brand": ser_brand(p.brand),
    }
    if detail:
        out.update(
            description=p.description, keywords=p.keywords, specs=spec_rows(p.specs), size_chart=p.size_chart,
            video_url=p.video_url, source_platform=p.source_platform, source_url=p.source_url,
            allow_return=p.allow_return, allow_exchange=p.allow_exchange, return_days=pol["return_days"],
            exchange_days=pol["exchange_days"], return_policy=pol,
            variants=[ser_variant(v) for v in p.variants], images=[ser_image(i) for i in p.images],
            color_catalog=color_catalog(p),
        )
    return out


def ser_product_light(p: Product, cur: CurrencyService) -> dict:
    """Light card used inside carts / wishlists."""
    kind = pricing_kind(p)
    return {"id": p.id, "name": p.name, "image": media_url(p.image), "price": float(p.price),
            "sale_price": float(p.sale_price) if p.sale_price is not None else None,
            "price_syp": cur.customer_syp(float(p.price), kind), "pricing_kind": kind,
            "vendor_id": p.vendor_id}


def ser_address(a: Address) -> dict:
    labels = {"home": "البيت", "work": "العمل", "other": "آخر"}
    return {
        "id": a.id, "user_id": a.user_id, "label": a.label, "label_type": a.label_type,
        "label_type_ar": labels.get(a.label_type, "آخر"), "recipient_name": a.recipient_name, "phone": a.phone,
        "country": a.country, "city": a.city, "state": a.state, "postal_code": a.postal_code,
        "street_address": a.street_address, "courier_notes": a.courier_notes,
        "latitude": a.latitude, "longitude": a.longitude,
        "has_coordinates": a.latitude is not None and a.longitude is not None,
        "is_default": a.is_default, "created_at": iso(a.created_at),
    }


def ser_user_brief(u: User | None) -> dict | None:
    return {"id": u.id, "name": u.name, "email": u.email, "phone": u.phone} if u else None


def source_label(item: OrderItem) -> str:
    if item.source_type == "external":
        return item.platform.name if item.platform else "خارجي"
    return "وصلة"


def display_name(item: OrderItem) -> str:
    return item.product_name or (item.product.name if item.product else None) or "منتج"


def sources_label(order: Order) -> str:
    labels = list(dict.fromkeys(source_label(i) for i in order.items))
    return " + ".join(labels) if labels else "وصلة"


def payment_helpers(p: Payment) -> dict:
    from .. import config

    method = p.payment_method
    allows_receipt = method not in config.PAYMENT_NO_RECEIPT
    needs_receipt = allows_receipt and p.status != "paid" and not p.receipt_path
    code = p.transaction_id or (p.meta or {}).get("transfer_code")
    rules = config.PAYMENT_RULES.get(method, {})
    needs_code = "transfer_code" in (rules.get("require") or []) and p.status != "paid" and not code
    return {"allows_receipt": allows_receipt, "needs_receipt": needs_receipt,
            "transfer_code": code, "needs_transfer_code": needs_code}


def method_label(method: str) -> str:
    from .. import config
    return config.PAYMENT_LABELS.get(method, method)


def ser_order(db: Session, order: Order, *, include_otp: bool = False, cur: CurrencyService | None = None) -> dict:
    d = dl.DeliveryService(db)
    pay = order.payment
    return {
        "id": order.id, "user_id": order.user_id, "vendor_id": order.vendor_id, "source_type": order.source_type,
        "status": order.status, "status_label": dl.customer_status_label(order.status),
        "status_key": dl.customer_status_key(order.status), "sources": sources_label(order),
        "subtotal": float(order.subtotal), "shipping_cost": float(order.shipping_cost),
        "discount_amount": float(order.discount_amount), "wallet_amount": float(order.wallet_amount or 0),
        "points_used": order.points_used, "total": float(order.total), "tracking_number": order.tracking_number,
        "shipping_method": order.shipping_method, "customer_notes": order.customer_notes,
        "is_gift": order.is_gift, "gift_wrapping": order.gift_wrapping, "gift_message": order.gift_message,
        "coupon_code": order.coupon_code, "placed_at": iso(order.placed_at), "delivered_at": iso(order.delivered_at),
        "canceled_at": iso(order.canceled_at), "cancellation_reason": order.cancellation_reason,
        "created_at": iso(order.created_at),
        "shipping_address": ser_address(order.shipping_address) if order.shipping_address else None,
        "payment": {"id": pay.id, "payment_method": pay.payment_method, "method_label": method_label(pay.payment_method),
                    "status": pay.status, "amount": float(pay.amount)} if pay else None,
        "driver": ser_user_brief(order.driver),
        "track_url": f"/orders/{order.id}/track",
        "items": [{
            "id": i.id, "name": display_name(i), "quantity": i.quantity, "unit_price": float(i.unit_price),
            "line_total": float(i.line_total), "source": source_label(i), "source_type": i.source_type,
            "external_url": i.external_url, "image": (i.meta or {}).get("image") or (media_url(i.product.image) if i.product else None),
            "product": {"id": i.product.id, "name": i.product.name} if i.product else None,
        } for i in order.items],
        "timeline": d.customer_timeline(order),
        "can_cancel": dl.can_customer_cancel(order), "cancel_policy": dl.customer_cancel_policy(order),
        "can_reorder": any(bool(i.product_id) for i in order.items),
        "invoice_url": f"/orders/{order.id}/invoice",
        **({"delivery_otp": order.delivery_otp, "otp_verified": bool(order.delivery_otp_verified_at)} if include_otp else {}),
    }
