"""Addresses, cart and orders (customer side)."""
from __future__ import annotations

import json
from datetime import datetime

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload

from .. import config
from ..config import settings
from ..db import get_db
from ..deps import current_user
from ..models import (
    Address, CartItem, Coupon, CouponRedemption, Order, OrderItem, Payment, Product, ProductVariant, PurchaseRequest,
    PurchaseRequestItem, User, Vendor, utcnow,
)
from ..services import delivery as dl
from ..services.commerce import coupon_discount, coupon_valid, debit_credit, find_coupon
from ..services.currency import CurrencyService
from ..services.notifier import Notifier
from ..services.serializers import (
    color_catalog, display_name, method_label, payment_helpers, ser_address, ser_order, ser_variant, source_label,
    sources_label, ser_image,
)
from ..utils import iso, media_url, save_upload, validation_error

router = APIRouter(tags=["shop"])


# ───────────────────────────── addresses ─────────────────────────────
class AddressIn(BaseModel):
    label: str | None = Field(default=None, max_length=100)
    label_type: str | None = Field(default=None, pattern="^(home|work|other)$")
    recipient_name: str = Field(min_length=1, max_length=255)
    phone: str = Field(min_length=1, max_length=50)
    country: str | None = Field(default=None, max_length=100)
    city: str = Field(min_length=1, max_length=100)
    state: str | None = Field(default=None, max_length=100)
    postal_code: str | None = Field(default=None, max_length=50)
    street_address: str = Field(min_length=1, max_length=500)
    courier_notes: str | None = Field(default=None, max_length=1000)
    latitude: float | None = Field(default=None, ge=-90, le=90)
    longitude: float | None = Field(default=None, ge=-180, le=180)
    is_default: bool | None = None


def _normalize_address(body: AddressIn) -> dict:
    data = body.model_dump()
    data["label_type"] = data.get("label_type") or "home"
    data["country"] = data.get("country") or "سوريا"
    data["postal_code"] = data.get("postal_code") or "-"
    data["is_default"] = bool(data.get("is_default"))
    if not data.get("label"):
        data["label"] = {"work": "العمل", "other": "عنوان آخر"}.get(data["label_type"], "البيت")
    return data


def _own_address(db: Session, user: User, address_id: int) -> Address:
    a = db.get(Address, address_id)
    if not a or a.user_id != user.id:
        raise HTTPException(403 if a else 404, detail="This action is unauthorized." if a else "Not found")
    return a


@router.get("/addresses")
def list_addresses(user: User = Depends(current_user), db: Session = Depends(get_db)):
    rows = db.scalars(select(Address).where(Address.user_id == user.id).order_by(Address.is_default.desc(), Address.id.desc())).all()
    return [ser_address(a) for a in rows]


@router.post("/addresses", status_code=201)
def create_address(body: AddressIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    data = _normalize_address(body)
    has_any = db.scalar(select(func.count(Address.id)).where(Address.user_id == user.id)) or 0
    if data["is_default"] or has_any == 0:
        db.query(Address).filter(Address.user_id == user.id).update({"is_default": False})
        data["is_default"] = True
    a = Address(user_id=user.id, **data)
    db.add(a)
    db.commit()
    return ser_address(a)


@router.put("/addresses/{address_id}")
def update_address(address_id: int, body: AddressIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    a = _own_address(db, user, address_id)
    data = _normalize_address(body)
    if data["is_default"]:
        db.query(Address).filter(Address.user_id == user.id, Address.id != a.id).update({"is_default": False})
    else:
        data["is_default"] = a.is_default
    for k, v in data.items():
        setattr(a, k, v)
    db.commit()
    return ser_address(a)


@router.post("/addresses/{address_id}/default")
def default_address(address_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    a = _own_address(db, user, address_id)
    db.query(Address).filter(Address.user_id == user.id).update({"is_default": False})
    a.is_default = True
    db.commit()
    return ser_address(a)


@router.delete("/addresses/{address_id}")
def delete_address(address_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    a = _own_address(db, user, address_id)
    was_default = a.is_default
    db.delete(a)
    db.commit()
    if was_default:
        nxt = db.scalar(select(Address).where(Address.user_id == user.id).order_by(Address.id.desc()))
        if nxt:
            nxt.is_default = True
            db.commit()
    return {"message": "تم حذف العنوان."}


# ───────────────────────────── cart ─────────────────────────────
def unit_now(item: CartItem) -> float:
    src = item.variant or item.product
    if not src:
        return 0.0
    return float(src.sale_price or src.price)


def stock_qty(item: CartItem) -> int:
    if item.variant:
        return int(item.variant.stock_qty)
    return int(sum(v.stock_qty for v in item.product.variants)) if item.product else 0


def out_of_stock(item: CartItem) -> bool:
    if item.variant:
        return int(item.variant.stock_qty) <= 0
    if item.product and item.product.variants:
        return sum(v.stock_qty for v in item.product.variants) <= 0
    return False


def ser_cart_item(db: Session, item: CartItem, cur: CurrencyService) -> dict:
    p = item.product
    from ..services.whatsapp import pricing_kind
    kind = pricing_kind(p)
    qty = stock_qty(item)
    oos = out_of_stock(item)
    unit = unit_now(item)
    return {
        "id": item.id, "user_id": item.user_id, "product_id": item.product_id, "product_variant_id": item.product_variant_id,
        "quantity": item.quantity, "saved_for_later": item.saved_for_later,
        "price_snapshot": item.price_snapshot, "unit_price_now": unit,
        "price_changed": item.price_snapshot is not None and abs(float(item.price_snapshot) - unit) > 0.009,
        "out_of_stock": oos, "low_stock": (not oos) and 0 < qty <= settings.low_stock_threshold, "stock_qty": qty,
        "product": {
            "id": p.id, "name": p.name, "image": media_url(p.image), "price": float(p.price),
            "sale_price": float(p.sale_price) if p.sale_price is not None else None, "pricing_kind": kind,
            "vendor": {"id": p.vendor.id, "store_name": p.vendor.store_name} if p.vendor else None,
            "variants": [ser_variant(v) for v in p.variants],
        },
        "variant": ser_variant(item.variant) if item.variant else None,
    }


def _cart_query(user: User):
    return (select(CartItem).options(
        selectinload(CartItem.product).selectinload(Product.vendor), selectinload(CartItem.product).selectinload(Product.variants),
        selectinload(CartItem.product).selectinload(Product.category), selectinload(CartItem.variant))
        .where(CartItem.user_id == user.id))


@router.get("/cart")
def show_cart(user: User = Depends(current_user), db: Session = Depends(get_db)):
    cur = CurrencyService(db)
    rows = db.scalars(_cart_query(user).order_by(CartItem.saved_for_later, CartItem.id.desc())).all()
    items = [r for r in rows if not r.saved_for_later]
    saved = [r for r in rows if r.saved_for_later]
    alerts = []
    for it in items:
        s = ser_cart_item(db, it, cur)
        name = it.product.name if it.product else "منتج"
        if s["out_of_stock"]:
            alerts.append({"type": "out_of_stock", "cart_item_id": it.id, "message": f"{name} نفد من المخزون."})
        elif s["low_stock"]:
            alerts.append({"type": "low_stock", "cart_item_id": it.id, "message": f"{name} أوشك على النفاد (متبقي {s['stock_qty']})."})
        if s["price_changed"]:
            alerts.append({"type": "price_changed", "cart_item_id": it.id,
                           "message": f"تغير سعر {name} من {it.price_snapshot} إلى {s['unit_price_now']}."})
    return {"items": [ser_cart_item(db, r, cur) for r in items], "saved_for_later": [ser_cart_item(db, r, cur) for r in saved],
            "meta": {"low_stock_threshold": settings.low_stock_threshold, "alerts": alerts}}


class CartAddIn(BaseModel):
    product_id: int
    variant_id: int | None = None
    quantity: int = Field(ge=1)
    saved_for_later: bool | None = None


@router.post("/cart/items", status_code=201)
def add_to_cart(body: CartAddIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    product = db.get(Product, body.product_id)
    if not product:
        raise validation_error(product_id="المنتج غير موجود.")
    variant = None
    if body.variant_id:
        variant = db.get(ProductVariant, body.variant_id)
        if not variant or variant.product_id != product.id:
            raise validation_error(variant_id="الخيار غير صالح.")
    saved = bool(body.saved_for_later)
    unit = float((variant.sale_price or variant.price) if variant else (product.sale_price or product.price or 0))
    item = db.scalar(select(CartItem).where(CartItem.user_id == user.id, CartItem.product_id == product.id,
                                            CartItem.product_variant_id == (variant.id if variant else None),
                                            CartItem.saved_for_later == saved))
    if item:
        item.quantity, item.price_snapshot = item.quantity + body.quantity, unit  # adding again increments
    else:
        item = CartItem(user_id=user.id, product_id=product.id, product_variant_id=variant.id if variant else None,
                        quantity=body.quantity, saved_for_later=saved, price_snapshot=unit)
        db.add(item)
    db.commit()
    return {"id": item.id, "quantity": item.quantity}


class CartUpdateIn(BaseModel):
    quantity: int | None = Field(default=None, ge=1)
    variant_id: int | None = None


@router.patch("/cart/items/{item_id}")
def update_cart_item(item_id: int, body: dict, user: User = Depends(current_user), db: Session = Depends(get_db)):
    item = db.scalar(select(CartItem).where(CartItem.id == item_id, CartItem.user_id == user.id))
    if not item:
        raise HTTPException(404, detail="Cart item not found")
    if body.get("quantity") is not None:
        q = int(body["quantity"])
        if q < 1:
            raise validation_error(quantity="الكمية يجب أن تكون 1 على الأقل.")
        item.quantity = q
    if "variant_id" in body:
        vid = body["variant_id"]
        item.product_variant_id = vid
        v = db.get(ProductVariant, vid) if vid else None
        if v:
            item.price_snapshot = float(v.sale_price or v.price)
    db.commit()
    return {"id": item.id, "quantity": item.quantity}


@router.post("/cart/items/{item_id}/save-for-later")
def save_for_later(item_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    item = db.scalar(select(CartItem).where(CartItem.id == item_id, CartItem.user_id == user.id))
    if not item:
        raise HTTPException(404, detail="Cart item not found")
    item.saved_for_later = True
    db.commit()
    return {"ok": True}


@router.post("/cart/items/{item_id}/move-to-cart")
def move_to_cart(item_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    item = db.scalar(select(CartItem).where(CartItem.id == item_id, CartItem.user_id == user.id))
    if not item:
        raise HTTPException(404, detail="Cart item not found")
    item.saved_for_later = False
    item.price_snapshot = unit_now(item)
    db.commit()
    return {"ok": True}


@router.delete("/cart/items/{item_id}")
def remove_cart_item(item_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    db.query(CartItem).filter(CartItem.id == item_id, CartItem.user_id == user.id).delete()
    db.commit()
    return {"message": "Cart item removed"}


# ───────────────────────────── orders ─────────────────────────────
def _own_order(db: Session, user: User, order_id: int) -> Order:
    o = db.scalar(select(Order).options(
        selectinload(Order.items).selectinload(OrderItem.product), selectinload(Order.items).selectinload(OrderItem.platform),
        selectinload(Order.items).selectinload(OrderItem.variant), selectinload(Order.payment), selectinload(Order.shipping_address),
        selectinload(Order.driver), selectinload(Order.delivery_events), selectinload(Order.user)).where(Order.id == order_id))
    if not o:
        raise HTTPException(404, detail="Not found")
    if o.user_id != user.id:
        raise HTTPException(403, detail="This action is unauthorized.")
    return o


@router.get("/orders")
def list_orders(user: User = Depends(current_user), db: Session = Depends(get_db)):
    rows = db.scalars(select(Order).options(
        selectinload(Order.items).selectinload(OrderItem.product), selectinload(Order.items).selectinload(OrderItem.platform),
        selectinload(Order.payment), selectinload(Order.shipping_address), selectinload(Order.driver), selectinload(Order.delivery_events))
        .where(Order.user_id == user.id).order_by(Order.created_at.desc())).all()
    return [ser_order(db, o) for o in rows]


@router.get("/orders/{order_id}")
def show_order(order_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    o = _own_order(db, user, order_id)
    dl.DeliveryService(db).ensure_initial_event(o)
    db.refresh(o)
    return ser_order(db, o, include_otp=True)


@router.get("/orders/{order_id}/tracking")
def order_tracking(order_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    o = _own_order(db, user, order_id)
    d = dl.DeliveryService(db)
    d.ensure_initial_event(o)
    db.refresh(o)
    key = dl.customer_status_key(o.status)
    pay = o.payment
    cur = CurrencyService(db)
    payment = None
    if pay:
        h = payment_helpers(pay)
        payment = {
            "method": pay.payment_method, "method_label": method_label(pay.payment_method), "status": pay.status,
            "icon": config.PAYMENT_ICONS.get(pay.payment_method), "brand": config.PAYMENT_BRAND.get(pay.payment_method),
            "transfer_code": h["transfer_code"], "needs_receipt": h["needs_receipt"], "allows_receipt": h["allows_receipt"],
            "needs_transfer_code": h["needs_transfer_code"], "has_receipt": bool(pay.receipt_path),
            "receipt_url": media_url(pay.receipt_path), "account_hint": config.PAYMENT_ACCOUNTS.get(pay.payment_method),
            "instructions": config.PAYMENT_INSTRUCTIONS.get(pay.payment_method, "").replace(
                "{amount}", f"{int(round(float(o.total) * cur.rate)):,} ل.س"),
        }
    return {
        "order_id": o.id, "status": o.status, "status_label": dl.customer_status_label(o.status), "status_key": key,
        "sources": sources_label(o), "tracking_number": o.tracking_number, "cancellation_reason": o.cancellation_reason,
        "can_cancel": dl.can_customer_cancel(o), "cancel_policy": dl.customer_cancel_policy(o),
        "can_reorder": any(bool(i.product_id) for i in o.items), "invoice_url": f"/orders/{o.id}/invoice",
        "estimated_delivery": d.estimated_delivery(o), "live_location": d.live_location(o),
        "progress_percent": d.progress_percent(o),
        "delivery_otp": o.delivery_otp if o.status in ("shipped", "out_for_delivery", "assigned", "picked_up") else None,
        "otp_verified": bool(o.delivery_otp_verified_at),
        "driver": {"id": o.driver.id, "name": o.driver.name, "phone": o.driver.phone}
        if o.driver and key in ("shipped", "out_for_delivery", "delivered") else None,
        "failure_reason": o.failure_reason, "failure_label": dl.FAILURE_REASONS.get(o.failure_reason, o.failure_reason) if o.failure_reason else None,
        "signature_url": media_url(o.signature_path), "proof_photo_url": media_url(o.proof_photo_path),
        "items": [{"name": display_name(i), "quantity": i.quantity, "source": source_label(i), "source_type": i.source_type,
                   "image": (i.meta or {}).get("image") or (media_url(i.product.image) if i.product else None)} for i in o.items],
        "timestamps": {k: iso(getattr(o, k)) for k in ("placed_at", "assigned_at", "picked_up_at", "out_for_delivery_at",
                                                        "delivered_at", "failed_at", "canceled_at")},
        "timeline": d.customer_timeline(o), "status_steps": d.customer_status_steps(o), "logistics": d.logistics_checklist(o),
        "where_now": dl.customer_status_label(o.status), "payment": payment,
    }


class CancelIn(BaseModel):
    reason: str = Field(min_length=3, max_length=1000)


@router.post("/orders/{order_id}/cancel")
def cancel_order(order_id: int, body: CancelIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    o = _own_order(db, user, order_id)
    if not dl.can_customer_cancel(o):
        raise HTTPException(422, detail={"message": "لا يمكن إلغاء هذا الطلب بعد مرحلة الشحن.", "cancel_policy": dl.customer_cancel_policy(o)})
    reason = body.reason.strip()
    dl.DeliveryService(db).transition(o, "cancelled", user, reason, {"customer_visible": True, "cancelled_by": "customer"})
    o.cancellation_reason = reason
    db.commit()
    return {"ok": True, "message": "تم إلغاء الطلب.", "order": ser_order(db, o)}


@router.post("/orders/{order_id}/reorder")
def reorder(order_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    o = _own_order(db, user, order_id)
    added, skipped = [], []
    for it in o.items:
        if not it.product_id or it.source_type == "external":
            skipped.append({"name": display_name(it), "reason": "منتج خارجي — أضيفيه يدوياً من الرابط.", "external_url": it.external_url})
            continue
        p = it.product
        if not p:
            skipped.append({"name": display_name(it), "reason": "المنتج غير متوفر."})
            continue
        v = it.variant
        unit = float((v.sale_price or v.price) if v else (p.sale_price or p.price))
        ci = db.scalar(select(CartItem).where(CartItem.user_id == user.id, CartItem.product_id == it.product_id,
                                              CartItem.product_variant_id == it.product_variant_id, CartItem.saved_for_later.is_(False)))
        if ci:
            ci.quantity, ci.price_snapshot = max(1, it.quantity), unit
        else:
            ci = CartItem(user_id=user.id, product_id=it.product_id, product_variant_id=it.product_variant_id,
                          quantity=max(1, it.quantity), price_snapshot=unit)
            db.add(ci)
        db.flush()
        added.append({"cart_item_id": ci.id, "name": display_name(it), "quantity": ci.quantity})
    db.commit()
    return {"ok": True, "added_count": len(added), "added": added, "skipped": skipped, "cart_url": "/cart",
            "message": "تمت إضافة المنتجات للسلة." if added else "ما في منتجات محلية لإعادة الطلب."}


@router.get("/orders/{order_id}/invoice")
def invoice(order_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    o = _own_order(db, user, order_id)
    rate = CurrencyService(db).rate
    a = o.shipping_address
    return {
        "invoice_number": f"INV-{o.id:06d}", "order_id": o.id, "issued_at": iso(utcnow()), "placed_at": iso(o.placed_at or o.created_at),
        "status": o.status, "status_label": dl.customer_status_label(o.status),
        "customer": {"name": o.user.name, "email": o.user.email, "phone": o.user.phone},
        "shipping_address": {"recipient_name": a.recipient_name, "phone": a.phone, "street_address": a.street_address,
                             "city": a.city, "state": a.state, "country": a.country} if a else None,
        "items": [{"name": display_name(i), "quantity": i.quantity, "unit_price": float(i.unit_price),
                   "line_total": float(i.line_total), "source": source_label(i)} for i in o.items],
        "totals": {"subtotal": float(o.subtotal), "shipping_cost": float(o.shipping_cost), "discount_amount": float(o.discount_amount),
                   "wallet_amount": float(o.wallet_amount or 0), "total": float(o.total), "total_syp": int(round(float(o.total) * rate)),
                   "currency": "AED", "aed_to_syp": rate},
        "coupon_code": o.coupon_code,
        "payment": {"method": o.payment.payment_method, "method_label": method_label(o.payment.payment_method),
                    "status": o.payment.status} if o.payment else None,
        "is_gift": o.is_gift, "gift_message": o.gift_message, "customer_notes": o.customer_notes, "print_url": f"/orders/{o.id}/invoice",
    }


class OtpIn(BaseModel):
    otp: str


@router.post("/orders/{order_id}/verify-otp")
def verify_order_otp(order_id: int, body: OtpIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    o = _own_order(db, user, order_id)
    dl.DeliveryService(db).verify_otp(o, body.otp, user)
    return {"message": "تم التحقق من رمز الاستلام.", "otp_verified": True}


@router.post("/orders/{order_id}/receipt")
async def upload_receipt(order_id: int, receipt: UploadFile | None = File(default=None), transfer_code: str | None = Form(default=None),
                         user: User = Depends(current_user), db: Session = Depends(get_db)):
    o = _own_order(db, user, order_id)
    pay = o.payment
    if not pay:
        raise HTTPException(422, detail="لا يوجد سجل دفع لهذا الطلب.")
    if pay.status == "paid":
        raise HTTPException(422, detail="الدفع مؤكَّد مسبقاً.")
    code = (transfer_code or "").strip()
    if not receipt and not code:
        raise HTTPException(422, detail="ارفع الوصل أو أدخل الكود.")
    if receipt:
        if pay.payment_method in config.PAYMENT_NO_RECEIPT:
            raise HTTPException(422, detail="طريقة الدفع هذه لا تستخدم إيصال صورة.")
        pay.receipt_path = await save_upload(receipt, "receipts/orders")
        pay.receipt_uploaded_at = utcnow()
    if code:
        pay.transaction_id = code
        pay.meta = {**(pay.meta or {}), "transfer_code": code, "proof_updated_by": user.id}
    db.commit()
    Notifier(db).push_admin("payment_receipt", f"إثبات دفع لطلب #{o.id}", f"{user.name or 'زبون'} أرسل إثبات دفع — بانتظار التأكيد",
                            f"وصل إثبات دفع للطلب رقم {o.id}", f"/admin/orders/{o.id}", {"order_id": o.id})
    return {"ok": True, "receipt_url": media_url(pay.receipt_path), "transfer_code": payment_helpers(pay)["transfer_code"],
            "message": "تم حفظ الإثبات. رح نأكّد الدفع من الداشبورد."}


def validate_proof(method: str, code: str, has_receipt: bool) -> str | None:
    rules = config.PAYMENT_RULES.get(method)
    if not rules:
        return "طريقة دفع غير مدعومة."
    has_code = bool(code.strip())
    for f in rules.get("require", []):
        if f == "transfer_code" and not has_code:
            return "كود تأكيد الدفع إلزامي لشام كاش."
        if f == "receipt" and not has_receipt:
            return "صورة الوصل إلزامية."
    one_of = rules.get("require_one_of")
    if one_of and not any((f == "transfer_code" and has_code) or (f == "receipt" and has_receipt) for f in one_of):
        return "لازم ترفعي صورة الوصل أو تدخلي كود التحويل (واحد منهم إلزامي)."
    return None


@router.post("/orders", status_code=201)
async def place_order(
    shipping_address_id: int = Form(...), payment_method: str = Form(...), billing_address_id: int | None = Form(default=None),
    transfer_code: str | None = Form(default=None), receipt: UploadFile | None = File(default=None),
    external_items: str | None = Form(default=None), shipping_method: str | None = Form(default=None),
    coupon_code: str | None = Form(default=None), customer_notes: str | None = Form(default=None),
    wallet_amount: float | None = Form(default=None), points_used: int | None = Form(default=None),
    is_gift: bool | None = Form(default=None), gift_wrapping: bool | None = Form(default=None),
    gift_message: str | None = Form(default=None), gift_recipient_name: str | None = Form(default=None),
    gift_recipient_phone: str | None = Form(default=None), gift_recipient_address: str | None = Form(default=None),
    user: User = Depends(current_user), db: Session = Depends(get_db),
):
    from ..services.settings_store import StoreSettings

    enabled = StoreSettings(db).enabled_payment_methods(config.PAYMENT_METHODS)
    if payment_method not in enabled:
        raise validation_error(payment_method="طريقة الدفع غير متاحة.")
    code = (transfer_code or "").strip()
    if err := validate_proof(payment_method, code, bool(receipt and receipt.filename)):
        raise HTTPException(422, detail={"message": err, "errors": {"payment": [err]}})
    address = db.get(Address, shipping_address_id)
    if not address or address.user_id != user.id:
        raise HTTPException(404, detail="Shipping address not found")
    if address.latitude is None or address.longitude is None:
        raise HTTPException(422, detail={"message": "حدّدي موقع التوصيل على الخريطة قبل تأكيد الطلب.", "code": "address_missing_coordinates"})

    try:
        ext_raw = json.loads(external_items) if external_items else []
    except json.JSONDecodeError:
        ext_raw = []
    ext_items = [e for e in (ext_raw if isinstance(ext_raw, list) else []) if isinstance(e, dict)]
    for e in ext_items:
        if not str(e.get("product_name") or "").strip():
            raise validation_error(external_items="اسم المنتج الخارجي مطلوب.")
        if int(e.get("quantity") or 0) < 1:
            raise validation_error(external_items="كمية المنتج الخارجي غير صالحة.")

    cart = db.scalars(_cart_query(user).where(CartItem.saved_for_later.is_(False))).all()
    if not cart and not ext_items:
        raise HTTPException(422, detail="Your cart is empty")

    receipt_path = await save_upload(receipt, "receipts/orders") if receipt and receipt.filename else None
    cur = CurrencyService(db)
    rate = cur.rate

    def unit_price(ci: CartItem) -> float:
        v, p = ci.variant, ci.product
        if v is not None:
            return float(v.sale_price if v.sale_price is not None else v.price)
        return float(p.sale_price if p.sale_price is not None else p.price)

    local_sub = sum(unit_price(c) * c.quantity for c in cart)
    ext_sub = sum(float(e.get("unit_price") or 0) * int(e.get("quantity") or 1) for e in ext_items)
    subtotal = local_sub + ext_sub
    methods = config.shipping_methods()
    method_key = shipping_method or "standard"
    ship_cfg = methods.get(method_key) or methods["standard"]
    shipping_cost = float(ship_cfg.get("fee", 0))
    gift = bool(is_gift)
    wrap = gift and bool(gift_wrapping)
    gift_fee = settings.gift_wrapping_fee if wrap else 0.0

    coupon = None
    discount = 0.0
    if coupon_code:
        coupon = find_coupon(db, coupon_code)
        if not coupon or not coupon_valid(coupon):
            raise validation_error(coupon="كود الخصم غير صالح أو منتهٍ.")
        discount = coupon_discount(coupon, subtotal)
        if discount <= 0:
            raise validation_error(coupon="لا يمكن تطبيق هذا الكوبون على سلتك.")

    points = int(points_used or 0)
    credit_wanted = int(round(float(wallet_amount or 0) + points * config.POINTS_TO_SYP))
    vendor_id = cart[0].product.vendor_id if cart else db.scalar(select(Vendor.id).limit(1))
    if not vendor_id:
        raise HTTPException(422, detail="لا يوجد متجر محلي مرتبط لإنشاء الطلب.")
    has_local, has_ext = bool(cart), bool(ext_items)
    source_type = "mixed" if has_local and has_ext else ("external" if has_ext else "local")

    rules = config.PAYMENT_RULES.get(payment_method, {})
    pay_status, initial_status, amount_syp = "pending", "pending", None
    total_before_credit = max(0.0, subtotal + shipping_cost + gift_fee - discount)
    if rules.get("start_preparing") or payment_method in config.PAYMENT_AUTO_CONFIRM:
        initial_status = "preparing"
    total_syp = int(round(total_before_credit * rate))
    if credit_wanted > 0:
        credit_wanted = min(credit_wanted, total_syp, int(user.store_credit_syp))
    if payment_method == "store_credit":
        amount_syp = max(0, total_syp - credit_wanted)
        if int(user.store_credit_syp) < total_syp:
            raise HTTPException(422, detail="رصيد المتجر غير كافٍ.")
        credit_wanted, pay_status, initial_status = total_syp, "paid", "preparing"
    if payment_method == "cash_on_delivery":
        pay_status, initial_status = "pending", "preparing"

    wallet_aed = credit_wanted / max(rate, 0.0001)
    order = Order(
        user_id=user.id, vendor_id=vendor_id, source_type=source_type, status=initial_status, subtotal=subtotal,
        shipping_cost=shipping_cost + gift_fee, tax_amount=0, discount_amount=discount, wallet_amount=wallet_aed,
        points_used=points, total=max(0.0, total_before_credit - wallet_aed), shipping_address_id=address.id,
        billing_address_id=billing_address_id, shipping_method=method_key, customer_notes=customer_notes, is_gift=gift,
        gift_wrapping=wrap, gift_message=gift_message if gift else None, gift_recipient_name=gift_recipient_name if gift else None,
        gift_recipient_phone=gift_recipient_phone if gift else None, gift_recipient_address=gift_recipient_address if gift else None,
        coupon_id=coupon.id if coupon else None, coupon_code=coupon.code if coupon else None, placed_at=utcnow(),
    )
    db.add(order)
    db.flush()

    if credit_wanted > 0:
        debit_credit(db, user, credit_wanted, "order_payment" if payment_method == "store_credit" else "order_wallet",
                     order, f"خصم رصيد/نقاط لطلبية #{order.id}")
        if payment_method != "store_credit" and credit_wanted >= total_syp:
            pay_status, initial_status = "paid", "preparing"
            order.status = initial_status
    if coupon and discount > 0:
        coupon.used_count += 1
        db.add(CouponRedemption(coupon_id=coupon.id, user_id=user.id, order_id=order.id, discount_amount=discount))
    if initial_status == "preparing":
        order.tracking_number = dl.generate_tracking_number(order)

    for ci in cart:
        up = unit_price(ci)
        db.add(OrderItem(order_id=order.id, source_type="local", product_id=ci.product_id, product_variant_id=ci.product_variant_id,
                         product_name=ci.product.name, quantity=ci.quantity, unit_price=up, line_total=up * ci.quantity,
                         meta={"image": media_url(ci.product.image)}))
        ci.product.sales_count = (ci.product.sales_count or 0) + ci.quantity

    groups: dict[str, list[dict]] = {}
    for e in ext_items:
        groups.setdefault(str(e.get("platform_id") or "none"), []).append(e)
    for key, lines in groups.items():
        platform_id = int(key) if key != "none" else None
        pr = PurchaseRequest(customer_id=user.id, order_id=order.id, platform_id=platform_id, url=lines[0].get("external_url"),
                             customer_notes=f"جزء من الطلبية #{order.id}", status="pending")
        db.add(pr)
        db.flush()
        for line in lines:
            qty, unit = int(line.get("quantity") or 1), float(line.get("unit_price") or 0)
            vd = dict(line.get("variant_data") or {})
            if line.get("image"):
                vd["image"] = line["image"]
            pri = PurchaseRequestItem(purchase_request_id=pr.id, product_name=line["product_name"], variant_data=vd or None, quantity=qty)
            db.add(pri)
            db.flush()
            db.add(OrderItem(order_id=order.id, source_type="external", platform_id=platform_id, product_id=None,
                             product_name=line["product_name"], external_url=line.get("external_url"),
                             purchase_request_item_id=pri.id, quantity=qty, unit_price=unit, line_total=unit * qty,
                             meta={"quote": vd.get("quote"), "image": line.get("image") or vd.get("image")}))

    db.add(Payment(order_id=order.id, payment_method=payment_method, transaction_id=code or None, amount=subtotal, status=pay_status,
                   paid_at=utcnow() if pay_status == "paid" else None, receipt_path=receipt_path,
                   receipt_uploaded_at=utcnow() if receipt_path else None,
                   meta={k: v for k, v in {
                       "transfer_code": code or None, "awaiting_admin_confirm": bool(rules.get("admin_confirm")),
                       "pay_at_delivery": payment_method == "cash_on_delivery",
                       "pay_at_delivery_note": "الدفع كامل عند التسليم" if payment_method == "cash_on_delivery" else None,
                       "amount_syp": amount_syp, "account_hint": config.PAYMENT_ACCOUNTS.get(payment_method)}.items() if v}))
    db.query(CartItem).filter(CartItem.user_id == user.id, CartItem.saved_for_later.is_(False)).delete()
    db.commit()

    db.refresh(order)
    d = dl.DeliveryService(db)
    d.ensure_initial_event(order)
    n = Notifier(db)
    n.notify_local_order_created(order)
    n.alert_admins_new_order(order)
    n.notify_customer_in_app(order, order.status, "بدأنا التحضير" if order.status == "preparing" else "منؤكّد الدفع ونبلّش التجهيز")
    out = ser_order(db, order, include_otp=False)
    return {"orders": [out], "order": out}
