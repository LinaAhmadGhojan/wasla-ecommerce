"""Admin API — dashboard, users, products (colours/SKUs), orders & delivery, purchase requests, batches, settings…"""
from __future__ import annotations

import re
import secrets
from datetime import datetime, timedelta

from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, selectinload

from .. import config
from ..db import get_db
from ..deps import admin_user
from ..models import (
    AdminAlert, Brand, Category, DeliveryEvent, DeviceSighting, ExchangeRate, ExternalPlatform, ExpressErrandRequest, ExpressQuestion, ExpressReview, MailOutbox,
    Order, OrderItem, Payment, ProcurementBatch, Product, ProductImage, ProductQuestion, ProductReview, ProductVariant,
    PurchaseRequest, PurchaseRequestPayment, ReturnExchangeRequest, Role, StoreCreditTransaction, User, Vendor, utcnow,
)
from ..security import hash_password, revoke_tokens
from ..services import delivery as dl
from ..services import express as ex
from ..services import image_search
from ..services.commerce import credit_credit, mask_email, recalculate_rating, ser_review
from ..services.currency import CurrencyService, current_rate_row, set_current_rate
from ..services.notifier import Notifier
from ..services.returns import REASONS as RETURN_REASONS, ReturnExchangePolicy
from ..services.serializers import (
    display_name, method_label, payment_helpers, ser_address, ser_order, ser_product, ser_variant, color_catalog, ser_image,
    source_label, sources_label,
)
from ..services.settings_store import DEFAULT_HOME_SECTIONS, StoreSettings
from ..services.whatsapp import WhatsappGatewayClient, WhatsappMessageBuilder, WhatsappPublisher, default_group, pricing_kind
from ..utils import ALLOWED_VIDEO, iso, media_url, paginate, save_upload, slugify, unique_slug, validation_error
from .admin_crud import coerce, to_bool

router = APIRouter(prefix="/admin", tags=["admin"])
Admin = Depends(admin_user)


def _page(request: Request, default: int = 15) -> tuple[int, int]:
    qp = request.query_params
    return max(1, int(qp.get("page") or 1)), min(100, max(1, int(qp.get("per_page") or default)))


# ───────────────────────────── upload ─────────────────────────────
@router.post("/upload")
async def upload(file: UploadFile = File(...), folder: str = Form(default="uploads"), _: User = Admin):
    safe = re.sub(r"[^a-z0-9/_-]", "", folder.lower()) or "uploads"
    rel = await save_upload(file, safe, max_mb=8)
    return {"path": rel, "url": media_url(rel)}


# ───────────────────────────── dashboard ─────────────────────────────
@router.get("/dashboard")
def dashboard(db: Session = Depends(get_db), _: User = Admin):
    cur = CurrencyService(db)
    pr_counts = dict(db.execute(select(PurchaseRequest.status, func.count(PurchaseRequest.id)).group_by(PurchaseRequest.status)).all())
    order_counts = dict(db.execute(select(Order.status, func.count(Order.id)).group_by(Order.status)).all())
    revenue_aed = db.scalar(select(func.coalesce(func.sum(Payment.amount), 0)).where(Payment.status == "paid")) or 0
    since = utcnow() - timedelta(days=13)
    daily = {d: 0 for d in ((since + timedelta(days=i)).date().isoformat() for i in range(14))}
    for placed, total in db.execute(select(Order.placed_at, Order.total).where(Order.placed_at >= since.replace(hour=0, minute=0, second=0))):
        if placed:
            k = placed.date().isoformat()
            if k in daily:
                daily[k] += 1
    low_stock = db.execute(
        select(Product.id, Product.name, func.sum(ProductVariant.stock_qty).label("q")).join(ProductVariant, ProductVariant.product_id == Product.id)
        .where(Product.is_active.is_(True)).group_by(Product.id, Product.name).having(func.sum(ProductVariant.stock_qty) <= 10)
        .order_by(func.sum(ProductVariant.stock_qty)).limit(6)).all()
    recent = db.scalars(select(Order).options(selectinload(Order.user), selectinload(Order.payment), selectinload(Order.items).selectinload(OrderItem.platform))
                        .order_by(Order.id.desc()).limit(6)).all()
    top = db.execute(select(OrderItem.product_name, func.sum(OrderItem.quantity)).where(OrderItem.product_id.is_not(None))
                     .group_by(OrderItem.product_name).order_by(func.sum(OrderItem.quantity).desc()).limit(5)).all()
    new_pr = pr_counts.get("pending", 0) + pr_counts.get("under_review", 0)
    return {
        "counts": {
            "users": db.scalar(select(func.count(User.id))) or 0, "products": db.scalar(select(func.count(Product.id))) or 0,
            "categories": db.scalar(select(func.count(Category.id))) or 0, "vendors": db.scalar(select(func.count(Vendor.id))) or 0,
            "orders": sum(order_counts.values()), "pending_orders": order_counts.get("pending", 0),
            "pending_returns": db.scalar(select(func.count(ReturnExchangeRequest.id)).where(ReturnExchangeRequest.status == "pending")) or 0,
            "unread_alerts": db.scalar(select(func.count(AdminAlert.id)).where(AdminAlert.read_at.is_(None))) or 0,
        },
        "revenue_aed": float(revenue_aed), "revenue_syp": cur.aed_to_syp(float(revenue_aed)),
        "exchange_rate": cur.rate, "product_fee": cur.product_fee_aed, "accessory_fee": cur.accessory_fee_aed,
        "orders_by_status": [{"status": s, "label": dl.status_label(s), "count": c} for s, c in order_counts.items()],
        "orders_by_day": [{"day": d, "count": c} for d, c in daily.items()],
        "pr_counts": pr_counts, "pr_new": new_pr,
        "pr_awaiting_payment": pr_counts.get("quoted", 0) + pr_counts.get("customer_approved", 0),
        "pr_purchasing": pr_counts.get("paid", 0) + pr_counts.get("purchasing", 0),
        "pr_ready": pr_counts.get("purchased", 0) + pr_counts.get("received", 0),
        "status_labels": PurchaseRequest.STATUS_LABELS,
        "low_stock": [{"id": i, "name": n, "stock": int(q or 0)} for i, n, q in low_stock],
        "top_products": [{"name": n, "qty": int(q)} for n, q in top],
        "recent_orders": [{"id": o.id, "customer": o.user.name if o.user else None, "source": sources_label(o), "status": o.status,
                           "status_label": dl.status_label(o.status), "total": float(o.total), "total_syp": cur.aed_to_syp(float(o.total)),
                           "placed_at": iso(o.placed_at or o.created_at)} for o in recent],
    }


# ───────────────────────────── notifications poll ─────────────────────────────
def _alert(a: AdminAlert) -> dict:
    return {"id": a.id, "type": a.type, "title": a.title, "body": a.body, "speak_text": a.speak_text, "action_url": a.action_url,
            "meta": a.meta, "read_at": iso(a.read_at), "created_at": iso(a.created_at)}


@router.get("/notifications/poll")
def poll(after_id: int = 0, db: Session = Depends(get_db), _: User = Admin):
    unread = db.scalars(select(AdminAlert).where(AdminAlert.read_at.is_(None)).order_by(AdminAlert.id.desc()).limit(30)).all()
    q = select(AdminAlert)
    if after_id > 0:
        q = q.where(AdminAlert.id > after_id)
    fresh = db.scalars(q.order_by(AdminAlert.id.desc()).limit(20)).all()
    return {"latest_id": db.scalar(select(func.max(AdminAlert.id))) or 0,
            "unread_count": db.scalar(select(func.count(AdminAlert.id)).where(AdminAlert.read_at.is_(None))) or 0,
            "unread": [_alert(a) for a in unread], "fresh": [_alert(a) for a in fresh]}


@router.post("/notifications/read-all")
def alerts_read_all(db: Session = Depends(get_db), _: User = Admin):
    db.query(AdminAlert).filter(AdminAlert.read_at.is_(None)).update({"read_at": utcnow()})
    db.commit()
    return {"ok": True}


@router.post("/notifications/{aid}/read")
def alert_read(aid: int, db: Session = Depends(get_db), _: User = Admin):
    a = db.get(AdminAlert, aid)
    if not a:
        raise HTTPException(404, detail="غير موجود")
    a.read_at = utcnow()
    db.commit()
    return {"ok": True, "id": a.id}


# ───────────────────────────── users ─────────────────────────────
def _ser_admin_user(u: User, db: Session) -> dict:
    return {"id": u.id, "name": u.name, "email": u.email, "phone": u.phone, "role_id": u.role_id, "role": u.role.name if u.role else None,
            "role_label": u.role.label if u.role else None, "is_active": u.is_active, "store_credit_syp": int(u.store_credit_syp or 0),
            "email_verified": bool(u.email_verified_at), "created_at": iso(u.created_at),
            "devices_count": db.scalar(select(func.count(DeviceSighting.id)).where(DeviceSighting.user_id == u.id)) or 0}


def _siblings(db: Session, user_id: int) -> list[User]:
    hashes = [h for (h,) in db.execute(select(DeviceSighting.token_hash).where(DeviceSighting.user_id == user_id))]
    if not hashes:
        return []
    ids = {i for (i,) in db.execute(select(DeviceSighting.user_id).where(DeviceSighting.token_hash.in_(hashes), DeviceSighting.user_id != user_id))}
    return list(db.scalars(select(User).where(User.id.in_(ids)))) if ids else []


@router.get("/roles")
def roles(db: Session = Depends(get_db), _: User = Admin):
    return {"data": [{"id": r.id, "name": r.name, "label": r.label} for r in db.scalars(select(Role).order_by(Role.label))]}


@router.get("/users")
def users_index(request: Request, db: Session = Depends(get_db), _: User = Admin):
    qp = request.query_params
    page, per = _page(request)
    q = select(User).order_by(User.created_at.desc())
    if qp.get("q"):
        like = f"%{qp['q']}%"
        q = q.where(or_(User.name.like(like), User.email.like(like), User.phone.like(like)))
    if qp.get("role"):
        q = q.where(User.role_id.in_(select(Role.id).where(Role.name == qp["role"])))
    if qp.get("shared_device") == "1":
        shared = [h for (h,) in db.execute(select(DeviceSighting.token_hash).group_by(DeviceSighting.token_hash)
                                           .having(func.count(func.distinct(DeviceSighting.user_id)) > 1))]
        q = q.where(User.id.in_(select(DeviceSighting.user_id).where(DeviceSighting.token_hash.in_(shared or [""]))))
    total = db.scalar(select(func.count()).select_from(q.order_by(None).subquery())) or 0
    rows = db.scalars(q.limit(per).offset((page - 1) * per)).all()
    out = []
    for u in rows:
        d = _ser_admin_user(u, db)
        d["shared_with"] = [{"id": s.id, "name": s.name} for s in _siblings(db, u.id)]
        out.append(d)
    return {"data": out, "meta": paginate(total, page, per)}


@router.get("/users/{uid}")
def users_show(uid: int, db: Session = Depends(get_db), _: User = Admin):
    u = db.get(User, uid)
    if not u:
        raise HTTPException(404, detail="غير موجود")
    tx = db.scalars(select(StoreCreditTransaction).where(StoreCreditTransaction.user_id == u.id).order_by(StoreCreditTransaction.id.desc()).limit(20)).all()
    sight = db.scalars(select(DeviceSighting).where(DeviceSighting.user_id == u.id).order_by(DeviceSighting.last_seen_at.desc())).all()
    return {**_ser_admin_user(u, db), "sightings": [{"id": s.id, "device_name": s.device_name, "platform": s.platform, "app": s.app,
                                                      "first_seen_at": iso(s.first_seen_at), "last_seen_at": iso(s.last_seen_at)} for s in sight],
            "siblings": [{"id": s.id, "name": s.name, "email": s.email} for s in _siblings(db, u.id)],
            "credit_transactions": [{"id": t.id, "amount_syp": t.amount_syp, "type": t.type, "notes": t.notes, "created_at": iso(t.created_at)} for t in tx],
            "orders_count": db.scalar(select(func.count(Order.id)).where(Order.user_id == u.id)) or 0}


@router.post("/users", status_code=201)
def users_create(body: dict, db: Session = Depends(get_db), _: User = Admin):
    for f in ("name", "email", "password", "role_id"):
        if not body.get(f):
            raise validation_error(**{f: "هذا الحقل مطلوب."})
    email = str(body["email"]).strip().lower()
    if db.scalar(select(User.id).where(User.email == email)):
        raise validation_error(email="هذا البريد مستخدم مسبقاً.")
    if len(str(body["password"])) < 6:
        raise validation_error(password="كلمة المرور 6 أحرف على الأقل.")
    u = User(name=body["name"], email=email, phone=body.get("phone") or None, password=hash_password(str(body["password"])),
             role_id=int(body["role_id"]), is_active=to_bool(body.get("is_active", True)), email_verified_at=utcnow(),
             privacy_settings=None)
    db.add(u)
    db.commit()
    return _ser_admin_user(u, db)


@router.put("/users/{uid}")
def users_update(uid: int, body: dict, db: Session = Depends(get_db), me: User = Admin):
    u = db.get(User, uid)
    if not u:
        raise HTTPException(404, detail="غير موجود")
    if body.get("email"):
        email = str(body["email"]).strip().lower()
        if db.scalar(select(User.id).where(User.email == email, User.id != u.id)):
            raise validation_error(email="هذا البريد مستخدم مسبقاً.")
        u.email = email
    for f in ("name", "phone"):
        if f in body:
            setattr(u, f, body[f] or None)
    if body.get("role_id"):
        u.role_id = int(body["role_id"])
    if body.get("password"):
        if len(str(body["password"])) < 6:
            raise validation_error(password="كلمة المرور 6 أحرف على الأقل.")
        u.password = hash_password(str(body["password"]))
    was_active = u.is_active
    if "is_active" in body:
        if u.id == me.id and not to_bool(body["is_active"]):
            raise validation_error(is_active="لا يمكنك تعطيل حسابك الحالي.")
        u.is_active = to_bool(body["is_active"])
    db.commit()
    if was_active and not u.is_active:
        revoke_tokens(db, u.id)
    return _ser_admin_user(u, db)


@router.delete("/users/{uid}")
def users_delete(uid: int, _: User = Admin):
    raise HTTPException(422, detail="حذف الحساب ممنوع. عطّلي الحساب مؤقتاً من حالة التفعيل.")


@router.post("/users/{uid}/add-credit")
def users_add_credit(uid: int, body: dict, db: Session = Depends(get_db), me: User = Admin):
    u = db.get(User, uid)
    if not u:
        raise HTTPException(404, detail="غير موجود")
    amount = coerce("int", body.get("amount_syp"))
    if not amount or amount < 1:
        raise validation_error(amount_syp="المبلغ غير صالح.")
    credit_credit(db, u, amount, StoreCreditTransaction.TYPE_TOP_UP, None, body.get("notes") or f"شحن يدوي من قِبَل {me.name}", me.id)
    db.commit()
    return {"ok": True, "message": f"تم شحن {amount:,} ل.س لرصيد {u.name}.", "store_credit_syp": int(u.store_credit_syp)}


@router.get("/drivers")
def drivers(db: Session = Depends(get_db), _: User = Admin):
    rid = db.scalar(select(Role.id).where(Role.name == "driver"))
    q = select(User).order_by(User.name)
    if rid:
        q = q.where(User.role_id == rid)
    return {"data": [{"id": u.id, "name": u.name, "phone": u.phone} for u in db.scalars(q)]}


# ───────────────────────────── products ─────────────────────────────
def _ser_admin_product(db: Session, p: Product, cur: CurrencyService, detail: bool = False) -> dict:
    kind = pricing_kind(p)
    out = {
        "id": p.id, "vendor_id": p.vendor_id, "category_id": p.category_id, "brand_id": p.brand_id, "name": p.name, "slug": p.slug,
        "image": media_url(p.image), "price": float(p.price), "sale_price": float(p.sale_price) if p.sale_price is not None else None,
        "price_syp": cur.customer_syp(float(p.price), kind), "pricing_type": p.pricing_type, "pricing_kind": kind,
        "is_featured": p.is_featured, "is_active": p.is_active, "is_flash_sale": p.is_flash_sale, "gender": p.gender,
        "fast_delivery": p.fast_delivery, "allow_return": p.allow_return, "allow_exchange": p.allow_exchange,
        "return_days": p.return_days, "exchange_days": p.exchange_days, "rating": p.rating, "total_reviews": p.total_reviews,
        "view_count": p.view_count, "sales_count": p.sales_count, "vendor_name": p.vendor.store_name if p.vendor else None,
        "category_name": p.category.name if p.category else None, "variants_count": len(p.variants), "images_count": len(p.images),
        "stock_total": sum(v.stock_qty for v in p.variants), "whatsapp_published_at": iso(p.whatsapp_published_at),
        "whatsapp_published_target": p.whatsapp_published_target, "created_at": iso(p.created_at),
    }
    if detail:
        out.update(description=p.description, keywords=p.keywords, specs=p.specs, size_chart=p.size_chart, video_url=p.video_url,
                   source_platform=p.source_platform, source_external_id=p.source_external_id, source_url=p.source_url,
                   flash_ends_at=iso(p.flash_ends_at), color_catalog=[_ser_color(c, cur, kind) for c in color_catalog(p)])
    return out


def _ser_color(g: dict, cur: CurrencyService, kind: str) -> dict:
    return {"key": g["key"], "name": g["name"], "hex": g["hex"], "images": [{"id": i["id"], "url": i["url"]} for i in g["images"]],
            "sizes": [{"id": s["variant"]["id"], "size_name": s["size_name"], "size_key": s["size_key"], "sku": s["variant"]["sku"],
                       "price": s["variant"]["price"], "stock_qty": s["variant"]["stock_qty"],
                       "price_syp": CurrencyService.format_syp(cur.customer_syp(s["variant"]["price"], kind))} for s in g["sizes"]]}


def _prod_q():
    return select(Product).options(selectinload(Product.vendor), selectinload(Product.category).selectinload(Category.parent),
                                   selectinload(Product.variants), selectinload(Product.images), selectinload(Product.brand))


@router.get("/products")
def products_index(request: Request, db: Session = Depends(get_db), _: User = Admin):
    qp = request.query_params
    page, per = _page(request)
    cur = CurrencyService(db)
    q = _prod_q().order_by(Product.created_at.desc())
    if qp.get("q"):
        like = f"%{qp['q']}%"
        q = q.where(or_(Product.name.like(like), Product.slug.like(like)))
    if qp.get("vendor_id"):
        q = q.where(Product.vendor_id == int(qp["vendor_id"]))
    if qp.get("active") in ("0", "1"):
        q = q.where(Product.is_active.is_(qp["active"] == "1"))
    total = db.scalar(select(func.count()).select_from(q.order_by(None).subquery())) or 0
    rows = db.scalars(q.limit(per).offset((page - 1) * per)).all()
    group = default_group(db)
    pub = WhatsappPublisher(db)
    return {"data": [_ser_admin_product(db, p, cur) for p in rows], "meta": paginate(total, page, per),
            "whatsapp": {"gateway_ready": bool(pub.gateway.status().get("ready")) if pub.gateway.enabled else False,
                         "gateway_enabled": pub.gateway.enabled, "recipient_phone": pub.builder.resolve_recipient_phone(group),
                         "can_send_to_group": bool(group and group.whatsapp_chat_id), "group_name": group.name if group else None,
                         "bulk_max": 8}}


PRODUCT_FIELDS = {"vendor_id": "int", "category_id": "int", "brand_id": "int", "name": "str", "slug": "str", "description": "str",
                  "keywords": "str", "price": "float", "sale_price": "float", "pricing_type": "str", "is_featured": "bool",
                  "is_active": "bool", "is_flash_sale": "bool", "flash_ends_at": "dt", "gender": "str", "fast_delivery": "bool",
                  "allow_return": "bool", "allow_exchange": "bool", "return_days": "int", "exchange_days": "int", "image": "str",
                  "video_url": "str", "source_url": "str", "source_external_id": "str", "source_platform": "str"}


def _clean_specs(specs) -> list[dict]:
    out = []
    for row in specs or []:
        if isinstance(row, dict):
            label, value = str(row.get("label") or "").strip(), str(row.get("value") or "").strip()
            if label or value:
                out.append({"label": label, "value": value})
    return out


def _clean_chart(chart) -> dict | None:
    if not isinstance(chart, dict):
        return None
    cols = [str(c).strip() for c in (chart.get("columns") or []) if str(c).strip()]
    rows = [[str(c) for c in r] for r in (chart.get("rows") or []) if isinstance(r, list) and "".join(str(c) for c in r)]
    if not rows:
        return None
    return {"unit": chart.get("unit") or "cm", "note": str(chart.get("note") or "").strip(), "columns": cols, "rows": rows}


def _apply_product(db: Session, p: Product, body: dict, creating: bool) -> None:
    data = {k: (coerce(kind, body[k]) if kind != "bool" else to_bool(body[k])) for k, kind in PRODUCT_FIELDS.items() if k in body}
    if creating:
        for req in ("vendor_id", "name", "price"):
            if data.get(req) in (None, ""):
                raise validation_error(**{req: "هذا الحقل مطلوب."})
    if data.get("pricing_type") not in (None, "product", "accessory"):
        raise validation_error(pricing_type="نوع التسعير غير صالح.")
    if data.get("vendor_id") and not db.get(Vendor, data["vendor_id"]):
        raise validation_error(vendor_id="المتجر غير موجود.")
    if "slug" in body or creating:
        base = data.get("slug") or data.get("name") or p.name
        data["slug"] = unique_slug(db, Product, base, exclude_id=p.id if p.id else None)
    for k, v in data.items():
        setattr(p, k, v)
    if "specs" in body:
        p.specs = _clean_specs(body["specs"]) or None
    if "size_chart" in body:
        p.size_chart = _clean_chart(body["size_chart"])


@router.post("/products", status_code=201)
def products_create(body: dict, db: Session = Depends(get_db), _: User = Admin):
    p = Product(is_active=True)
    _apply_product(db, p, body, True)
    db.add(p)
    db.commit()
    return _ser_admin_product(db, p, CurrencyService(db), detail=True)


@router.get("/products/{pid}")
def products_show(pid: int, db: Session = Depends(get_db), _: User = Admin):
    p = db.scalar(_prod_q().where(Product.id == pid))
    if not p:
        raise HTTPException(404, detail="غير موجود")
    return _ser_admin_product(db, p, CurrencyService(db), detail=True)


@router.put("/products/{pid}")
def products_update(pid: int, body: dict, db: Session = Depends(get_db), _: User = Admin):
    p = db.scalar(_prod_q().where(Product.id == pid))
    if not p:
        raise HTTPException(404, detail="غير موجود")
    _apply_product(db, p, body, False)
    db.commit()
    return _ser_admin_product(db, p, CurrencyService(db), detail=True)


@router.delete("/products/{pid}")
def products_delete(pid: int, db: Session = Depends(get_db), _: User = Admin):
    p = db.get(Product, pid)
    if not p:
        raise HTTPException(404, detail="غير موجود")
    db.delete(p)
    db.commit()
    return {"ok": True}


def _norm_key(key: str, fallback: str) -> str:
    raw = key.strip() or fallback
    slug = slugify(raw, "")
    return slug or f"key-{secrets.token_hex(4)}"


def _refresh_primary(db: Session, p: Product) -> None:
    db.flush()
    db.refresh(p, ["images"])
    first = p.images[0] if p.images else None
    for im in p.images:
        im.is_primary = False
    if first:
        first.is_primary = True
        p.image = first.path
    low = db.scalar(select(func.min(ProductVariant.price)).where(ProductVariant.product_id == p.id))
    if low is not None:
        p.price = low


@router.post("/products/{pid}/colors")
async def products_color_save(pid: int, request: Request, db: Session = Depends(get_db), _: User = Admin):
    """Multipart: name, key, original_key, hex, sizes (JSON string), delete_images (JSON), images[]."""
    import json

    p = db.scalar(_prod_q().where(Product.id == pid))
    if not p:
        raise HTTPException(404, detail="غير موجود")
    form = await request.form()
    name = str(form.get("name") or "").strip()
    if not name:
        raise validation_error(name="اسم اللون مطلوب.")
    sizes = json.loads(str(form.get("sizes") or "[]"))
    delete_ids = [int(i) for i in json.loads(str(form.get("delete_images") or "[]"))]
    files = [f for f in form.getlist("images") if getattr(f, "filename", None)]
    original = _norm_key(str(form.get("original_key") or ""), "") if str(form.get("original_key") or "").strip() else ""
    key = _norm_key(str(form.get("key") or ""), name)
    hex_ = str(form.get("hex") or "").strip() or None

    for im in list(p.images):
        if im.id in delete_ids:
            db.delete(im)
    db.flush()
    if original and original != key:
        for im in p.images:
            if im.color_key == original:
                im.color_key, im.color_name = key, name
        for v in p.variants:
            m = dict(v.meta or {})
            if m.get("color_key") == original:
                m.update(color_key=key, color_name=name)
                v.meta = m
    for im in p.images:
        if im.color_key in (key, str(form.get("key") or "")):
            im.color_key, im.color_name = key, name
    sort = max([im.sort_order for im in p.images if im.color_key == key] or [0])
    for f in files:
        sort += 1
        path = await save_upload(f, f"products/{p.id}/{key}")
        db.add(ProductImage(product_id=p.id, color_key=key, color_name=name, path=path, sort_order=sort, is_primary=False))
    db.flush()
    db.refresh(p, ["images", "variants"])
    paths = [im.path for im in sorted([i for i in p.images if i.color_key == key], key=lambda i: i.sort_order)]
    keep: list[int] = []
    owned = {original, key}
    for row in sizes:
        if row.get("_delete"):
            v = db.get(ProductVariant, row.get("id")) if row.get("id") else None
            if v and v.product_id == p.id:
                db.delete(v)
            continue
        size_name = str(row.get("size_name") or "").strip()
        if not size_name:
            raise validation_error(size_name="اسم المقاس مطلوب.")
        size_key = _norm_key(str(row.get("size_key") or ""), size_name)
        sku = str(row.get("sku") or "").strip() or f"{key}-{size_key}-{p.id}".upper()
        meta = {"color_key": key, "color_name": name, "color_hex": hex_, "size_key": size_key, "size": size_name, "images": paths}
        payload = dict(sku=sku, option_name="اللون / المقاس", option_value=f"{name} / {size_name}",
                       price=float(coerce("float", row.get("price")) or p.price), sale_price=None,
                       stock_qty=int(coerce("int", row.get("stock_qty")) or 0), meta=meta)
        v = db.get(ProductVariant, row["id"]) if row.get("id") else None
        if v and v.product_id != p.id:
            v = None
        clash = db.scalar(select(ProductVariant.id).where(ProductVariant.sku == sku, ProductVariant.id != (v.id if v else 0)))
        if clash:
            payload["sku"] = f"{sku}-{secrets.token_hex(2)}"
        if v:
            for k, val in payload.items():
                setattr(v, k, val)
        else:
            v = ProductVariant(product_id=p.id, **payload)
            db.add(v)
        db.flush()
        keep.append(v.id)
    for v in list(p.variants):
        if (v.meta or {}).get("color_key") in owned and v.id not in keep:
            db.delete(v)
    _refresh_primary(db, p)
    db.commit()
    db.refresh(p, ["images", "variants"])
    cur = CurrencyService(db)
    group = next((g for g in color_catalog(p) if g["key"] == key), None)
    return {"ok": True, "message": f"تم حفظ لون «{name}».", "color": _ser_color(group, cur, pricing_kind(p)) if group else None}


@router.delete("/products/{pid}/colors")
def products_color_delete(pid: int, key: str, db: Session = Depends(get_db), _: User = Admin):
    p = db.scalar(_prod_q().where(Product.id == pid))
    if not p:
        raise HTTPException(404, detail="غير موجود")
    k = _norm_key(key, key)
    for im in list(p.images):
        if im.color_key in (k, key):
            db.delete(im)
    for v in list(p.variants):
        if (v.meta or {}).get("color_key") in (k, key):
            db.delete(v)
    _refresh_primary(db, p)
    db.commit()
    return {"ok": True, "message": "تم حذف اللون."}


@router.get("/products/{pid}/whatsapp")
def whatsapp_share(pid: int, db: Session = Depends(get_db), _: User = Admin):
    p = db.scalar(_prod_q().where(Product.id == pid))
    if not p:
        raise HTTPException(404, detail="غير موجود")
    group = default_group(db)
    b = WhatsappMessageBuilder(db)
    pub = WhatsappPublisher(db)
    msg = b.from_product(p, group)
    st = pub.gateway.status()
    return {"product": {"id": p.id, "name": p.name, "image": media_url(p.image)}, "message": msg,
            "group": {"id": group.id, "name": group.name, "whatsapp_chat_id": group.whatsapp_chat_id} if group else None,
            "recipient_phone": b.resolve_recipient_phone(group), "share_url": b.share_url(msg, group),
            "gateway_enabled": pub.gateway.enabled, "gateway_ready": bool(st.get("ready")), "gateway_error": st.get("error"),
            "can_send_to_group": bool(group and group.whatsapp_chat_id), "default_target": "phone"}


@router.post("/products/{pid}/whatsapp/send")
def whatsapp_send(pid: int, body: dict, db: Session = Depends(get_db), _: User = Admin):
    p = db.scalar(_prod_q().where(Product.id == pid))
    if not p:
        raise HTTPException(404, detail="غير موجود")
    target = body.get("target")
    if target not in ("phone", "group"):
        raise validation_error(target="الوجهة غير صالحة.")
    try:
        WhatsappPublisher(db).send_product(p, target, include_image=True)
    except Exception as exc:  # noqa: BLE001
        raw = str(exc)
        hint = "واتساب غير متصل. اربطي الحساب من صفحة الاتصال وامسحي QR." if "not_ready" in raw else raw
        raise HTTPException(422, detail=f"فشل إرسال «{p.name}»: {hint}")
    return {"ok": True, "message": f"تم إرسال «{p.name}» (مع الصورة) — منشور ✓"}


@router.post("/products/whatsapp/bulk-send")
def whatsapp_bulk(body: dict, db: Session = Depends(get_db), _: User = Admin):
    ids = [int(i) for i in body.get("product_ids") or []]
    if not ids:
        raise validation_error(product_ids="اختاري منتجاً واحداً على الأقل.")
    if len(ids) > 8:
        raise validation_error(product_ids="الحد الأقصى 8 منتجات بمرة واحدة. أرسلي على دفعات.")
    if body.get("target") not in ("phone", "group"):
        raise validation_error(target="الوجهة غير صالحة.")
    res = WhatsappPublisher(db).send_many(ids, body["target"])
    if res["sent"] == 0:
        raise HTTPException(422, detail="ما انبعت ولا منتج. " + " | ".join(res["failed"]))
    msg = f"تم إرسال {res['sent']} منتج وعلّمناهم «منشور»."
    if res["failed"]:
        msg += f" فشل: {len(res['failed'])} — " + " | ".join(res["failed"][:3])
    return {"ok": True, "message": msg, **res}


@router.post("/image-search/reindex")
def reindex(db: Session = Depends(get_db), _: User = Admin):
    return {"ok": True, **image_search.index_products(db)}


# ───────────────────────────── orders & delivery ─────────────────────────────
def _order_q():
    return select(Order).options(
        selectinload(Order.user), selectinload(Order.payment), selectinload(Order.driver), selectinload(Order.items).selectinload(OrderItem.platform),
        selectinload(Order.items).selectinload(OrderItem.product), selectinload(Order.items).selectinload(OrderItem.variant),
        selectinload(Order.shipping_address), selectinload(Order.delivery_events).selectinload(DeliveryEvent.actor),
        selectinload(Order.purchase_requests).selectinload(PurchaseRequest.platform), selectinload(Order.purchase_requests).selectinload(PurchaseRequest.items))


@router.get("/orders")
def orders_unified(request: Request, db: Session = Depends(get_db), _: User = Admin):
    """Unified inbox: local/mixed orders + legacy external requests (not linked to an order)."""
    qp = request.query_params
    source, status = qp.get("source"), qp.get("status")
    cur = CurrencyService(db)
    rows: list[dict] = []
    for o in db.scalars(_order_q().order_by(Order.placed_at.desc(), Order.id.desc())):
        sources = sources_label(o)
        if o.source_type == "mixed":
            skey = "mixed"
        elif o.source_type == "external":
            first = next((i for i in o.items if i.source_type == "external"), None)
            skey = (first.platform.slug if first and first.platform else "external")
        else:
            skey = "wasla"
        rows.append({"key": f"order-{o.id}", "type": "order", "id": o.id, "source": sources, "source_key": skey,
                     "customer_name": o.user.name if o.user else None, "customer_phone": o.user.phone if o.user else None,
                     "status": o.status, "status_label": dl.status_label(o.status), "amount_aed": float(o.total),
                     "amount_label": f"{float(o.total):,.2f} د.إ", "amount_syp": cur.aed_to_syp(float(o.total)),
                     "payment_status": o.payment.status if o.payment else None,
                     "payment_method": o.payment.payment_method if o.payment else None,
                     "sort_at": (o.placed_at or o.created_at).timestamp(), "created_at": (o.placed_at or o.created_at).strftime("%Y-%m-%d %H:%M"),
                     "admin_url": f"/admin/orders/{o.id}", "track_url": f"/orders/{o.id}/track"})
    for pr in db.scalars(select(PurchaseRequest).options(selectinload(PurchaseRequest.customer), selectinload(PurchaseRequest.platform))
                         .where(PurchaseRequest.order_id.is_(None)).order_by(PurchaseRequest.created_at.desc())):
        name = pr.platform.name if pr.platform else "خارجي"
        rows.append({"key": f"external-{pr.id}", "type": "external", "id": pr.id, "source": f"{name} (قديم)",
                     "source_key": pr.platform.slug if pr.platform else "external",
                     "customer_name": pr.customer.name if pr.customer else None, "customer_phone": pr.customer.phone if pr.customer else None,
                     "status": pr.status, "status_label": PurchaseRequest.STATUS_LABELS.get(pr.status, pr.status), "amount_aed": None,
                     "amount_label": f"{pr.final_price_syp:,} ل.س" if pr.final_price_syp else "—", "amount_syp": pr.final_price_syp,
                     "payment_status": None, "payment_method": None, "sort_at": pr.created_at.timestamp(),
                     "created_at": pr.created_at.strftime("%Y-%m-%d %H:%M"), "admin_url": f"/admin/purchase-requests/{pr.id}", "track_url": None})
    if source == "wasla":
        rows = [r for r in rows if r["source_key"] == "wasla" or "وصلة" in r["source"]]
    elif source:
        rows = [r for r in rows if r["source_key"] == source or source.lower() in r["source"].lower()]
    if status:
        rows = [r for r in rows if r["status"] == status]
    rows.sort(key=lambda r: r["sort_at"], reverse=True)
    page, per = _page(request, 20)
    return {"data": rows[(page - 1) * per: page * per], "meta": paginate(len(rows), page, per),
            "statuses": dl.ADMIN_SELECTABLE, "pr_statuses": PurchaseRequest.STATUS_LABELS,
            "platforms": [{"slug": p.slug, "name": p.name} for p in db.scalars(select(ExternalPlatform))]}


def _admin_order(db: Session, o: Order) -> dict:
    cur = CurrencyService(db)
    d = dl.DeliveryService(db)
    pay = o.payment
    base = ser_order(db, o, include_otp=True)
    helpers = payment_helpers(pay) if pay else {}
    base.update({
        "customer": {"id": o.user.id, "name": o.user.name, "email": o.user.email, "phone": o.user.phone} if o.user else None,
        "total_syp": cur.aed_to_syp(float(o.total)), "exchange_rate": cur.rate,
        "customer_status_label": dl.customer_status_label(o.status), "customer_status_steps": d.customer_status_steps(o),
        "next_statuses": [s for s in dl.allowed_next(o.status) if s != "confirmed"],
        "logistics_checklist": d.logistics_checklist(o), "failure_reasons": dl.FAILURE_REASONS, "statuses": dl.ADMIN_SELECTABLE,
        "failure_label": dl.FAILURE_REASONS.get(o.failure_reason) if o.failure_reason else None,
        "signature_url": media_url(o.signature_path), "proof_photo_url": media_url(o.proof_photo_path),
        "delivery_otp_attempts": o.delivery_otp_attempts,
        "payment_detail": {
            "method": pay.payment_method, "method_label": method_label(pay.payment_method), "status": pay.status,
            "transfer_code": helpers.get("transfer_code"), "receipt_url": media_url(pay.receipt_path), "amount": float(pay.amount),
            "paid_at": iso(pay.paid_at), "meta": pay.meta, "icon": config.PAYMENT_ICONS.get(pay.payment_method),
        } if pay else None,
        "events": [{"id": e.id, "status": e.status, "title": e.title, "note": e.note, "meta": e.meta, "created_at": iso(e.created_at),
                    "actor": e.actor.name if e.actor else None} for e in o.delivery_events],
        "purchase_requests": [{"id": pr.id, "status": pr.status, "status_label": PurchaseRequest.STATUS_LABELS.get(pr.status, pr.status),
                               "platform": pr.platform.name if pr.platform else None, "items_count": len(pr.items)} for pr in o.purchase_requests],
        "gift": {"is_gift": o.is_gift, "wrapping": o.gift_wrapping, "message": o.gift_message, "recipient_name": o.gift_recipient_name,
                 "recipient_phone": o.gift_recipient_phone, "recipient_address": o.gift_recipient_address},
        "assigned_at": iso(o.assigned_at), "out_for_delivery_at": iso(o.out_for_delivery_at),
    })
    return base


def _get_order(db: Session, oid: int) -> Order:
    o = db.scalar(_order_q().where(Order.id == oid))
    if not o:
        raise HTTPException(404, detail="غير موجود")
    return o


@router.get("/orders/local")
def orders_local(request: Request, db: Session = Depends(get_db), _: User = Admin):
    qp = request.query_params
    page, per = _page(request, 20)
    cur = CurrencyService(db)
    q = select(Order).options(selectinload(Order.user), selectinload(Order.payment), selectinload(Order.driver)).order_by(Order.placed_at.desc())
    if qp.get("status"):
        q = q.where(Order.status == qp["status"])
    if qp.get("payment"):
        q = q.where(Order.id.in_(select(Payment.order_id).where(Payment.payment_method == qp["payment"])))
    total = db.scalar(select(func.count()).select_from(q.order_by(None).subquery())) or 0
    rows = db.scalars(q.limit(per).offset((page - 1) * per)).all()
    return {"data": [{"id": o.id, "customer": o.user.name if o.user else None, "status": o.status, "status_label": dl.status_label(o.status),
                      "total": float(o.total), "total_syp": cur.aed_to_syp(float(o.total)), "payment_method": o.payment.payment_method if o.payment else None,
                      "payment_label": method_label(o.payment.payment_method) if o.payment else None,
                      "payment_status": o.payment.status if o.payment else None, "driver": o.driver.name if o.driver else None,
                      "placed_at": iso(o.placed_at)} for o in rows], "meta": paginate(total, page, per),
            "statuses": dl.ADMIN_SELECTABLE, "payment_methods": config.PAYMENT_LABELS}


@router.get("/orders/{oid}")
def order_show(oid: int, db: Session = Depends(get_db), _: User = Admin):
    o = _get_order(db, oid)
    dl.DeliveryService(db).ensure_initial_event(o)
    db.refresh(o)
    return _admin_order(db, _get_order(db, oid))


@router.patch("/orders/{oid}/status")
def order_status(oid: int, body: dict, db: Session = Depends(get_db), me: User = Admin):
    o = _get_order(db, oid)
    status = str(body.get("status") or "")
    if not status:
        raise validation_error(status="الحالة مطلوبة.")
    d = dl.DeliveryService(db)
    if status == "failed_delivery":
        if not body.get("failure_reason"):
            raise validation_error(failure_reason="سبب التعذّر مطلوب.")
        d.mark_failed(o, body["failure_reason"], body.get("note"), me)
    else:
        d.transition(o, status, me, body.get("note"))
    return {"ok": True, "message": "تم تحديث حالة الطلب.", "order": _admin_order(db, _get_order(db, oid))}


@router.post("/orders/{oid}/confirm-payment")
def order_confirm_payment(oid: int, db: Session = Depends(get_db), me: User = Admin):
    o = _get_order(db, oid)
    if o.payment:
        o.payment.status, o.payment.paid_at = "paid", utcnow()
        db.commit()
    d = dl.DeliveryService(db)
    d.ensure_initial_event(o)
    if o.status in ("pending", "confirmed"):
        d.transition(o, "preparing", me, "تأكيد الدفع — بدء التجهيز")
    return {"ok": True, "message": "تم تأكيد الدفع وبدء التجهيز.", "order": _admin_order(db, _get_order(db, oid))}


@router.post("/orders/{oid}/reject-payment")
def order_reject_payment(oid: int, body: dict, db: Session = Depends(get_db), me: User = Admin):
    o = _get_order(db, oid)
    if not o.payment or o.payment.status == "paid":
        raise HTTPException(422, detail="لا توجد دفعة قابلة للرفض.")
    o.payment.status = "failed"
    o.payment.meta = {**(o.payment.meta or {}), "rejected_by": me.id, "reject_note": body.get("note")}
    dl.DeliveryService(db).record(o, o.status, "رفض إثبات الدفع", me, {"customer_visible": True}, body.get("note") or "إثبات الدفع غير صالح — أعيدي رفع الإثبات")
    db.commit()
    return {"ok": True, "message": "تم رفض الإثبات.", "order": _admin_order(db, _get_order(db, oid))}


@router.post("/orders/{oid}/assign-driver")
def order_assign(oid: int, body: dict, db: Session = Depends(get_db), me: User = Admin):
    o = _get_order(db, oid)
    driver = db.get(User, int(body.get("driver_id") or 0))
    if not driver:
        raise validation_error(driver_id="اختاري مندوباً.")
    dl.DeliveryService(db).assign_driver(o, driver, me)
    return {"ok": True, "message": "تم تسجيل إسناد المندوب داخلياً (ما يغيّر حالة الزبون).", "order": _admin_order(db, _get_order(db, oid))}


@router.post("/orders/{oid}/logistics")
def order_logistics(oid: int, body: dict, db: Session = Depends(get_db), me: User = Admin):
    o = _get_order(db, oid)
    dl.DeliveryService(db).add_logistics_note(o, str(body.get("logistics") or ""), me, body.get("note"))
    return {"ok": True, "message": "تم تسجيل المرحلة اللوجستية — ظاهرة للزبون.", "order": _admin_order(db, _get_order(db, oid))}


@router.post("/orders/{oid}/regenerate-otp")
def order_regen_otp(oid: int, db: Session = Depends(get_db), me: User = Admin):
    o = _get_order(db, oid)
    if o.status not in ("shipped", "out_for_delivery", "assigned", "picked_up", "failed_delivery"):
        raise HTTPException(422, detail="لا يمكن إعادة توليد الرمز في هذه الحالة.")
    o.delivery_otp, o.delivery_otp_verified_at, o.delivery_otp_attempts = dl.generate_otp(), None, 0
    dl.DeliveryService(db).record(o, o.status, "إعادة توليد رمز الاستلام", me, {"customer_visible": False})
    db.commit()
    return {"ok": True, "message": "تم توليد رمز استلام جديد.", "order": _admin_order(db, _get_order(db, oid))}


@router.post("/orders/{oid}/verify-otp")
def order_verify_otp(oid: int, body: dict, db: Session = Depends(get_db), me: User = Admin):
    o = _get_order(db, oid)
    dl.DeliveryService(db).verify_otp(o, str(body.get("otp") or ""), me)
    return {"ok": True, "message": "تم التحقق من رمز الاستلام.", "order": _admin_order(db, _get_order(db, oid))}


@router.post("/orders/{oid}/deliver")
async def order_deliver(oid: int, otp: str | None = Form(default=None), signature: UploadFile | None = File(default=None),
                        proof_photo: UploadFile | None = File(default=None), db: Session = Depends(get_db), me: User = Admin):
    o = _get_order(db, oid)
    sig = await save_upload(signature, "delivery/signatures") if signature and signature.filename else None
    photo = await save_upload(proof_photo, "delivery/proofs") if proof_photo and proof_photo.filename else None
    dl.DeliveryService(db).mark_delivered(o, otp, sig, photo, me, require_otp=True)
    return {"ok": True, "message": "تم تسليم الطلب بنجاح.", "order": _admin_order(db, _get_order(db, oid))}


@router.post("/orders/{oid}/fail-delivery")
def order_fail(oid: int, body: dict, db: Session = Depends(get_db), me: User = Admin):
    o = _get_order(db, oid)
    if not body.get("failure_reason"):
        raise validation_error(failure_reason="سبب التعذّر مطلوب.")
    dl.DeliveryService(db).mark_failed(o, body["failure_reason"], body.get("note"), me)
    return {"ok": True, "message": "تم تسجيل تعذّر التسليم.", "order": _admin_order(db, _get_order(db, oid))}


# ───────────────────────────── purchase requests ─────────────────────────────
FORWARD = {"pending": "under_review", "under_review": "quoted", "quoted": "customer_approved", "customer_approved": "paid",
           "paid": "purchasing", "purchasing": "purchased", "purchased": "received"}
TERMINAL = {"received", "cancelled", "rejected"}


def _pr_q():
    return select(PurchaseRequest).options(selectinload(PurchaseRequest.customer), selectinload(PurchaseRequest.platform),
                                           selectinload(PurchaseRequest.items), selectinload(PurchaseRequest.payments),
                                           selectinload(PurchaseRequest.procurement_batch))


def _ser_admin_pr(pr: PurchaseRequest, cur: CurrencyService, detail: bool = False) -> dict:
    last = pr.payments[-1] if pr.payments else None
    out = {"id": pr.id, "status": pr.status, "status_label": PurchaseRequest.STATUS_LABELS.get(pr.status, pr.status),
           "customer": {"id": pr.customer.id, "name": pr.customer.name, "phone": pr.customer.phone} if pr.customer else None,
           "platform": pr.platform.name if pr.platform else None, "url": pr.url, "order_id": pr.order_id,
           "estimated_price": pr.estimated_price, "final_price": pr.final_price, "final_price_syp": pr.final_price_syp,
           "estimated_price_syp": pr.estimated_price_syp, "created_at": iso(pr.created_at),
           "items_count": len(pr.items), "batch": pr.procurement_batch.reference if pr.procurement_batch else None,
           "latest_payment_status": last.status if last else None}
    if detail:
        out.update(customer_notes=pr.customer_notes, admin_notes=pr.admin_notes, exchange_rate=pr.exchange_rate, current_rate=cur.rate,
                   quoted_at=iso(pr.quoted_at), customer_approved_at=iso(pr.customer_approved_at), product_fee=cur.product_fee_aed,
                   items=[{"id": i.id, "product_name": i.product_name, "variant_data": i.variant_data, "quantity": i.quantity,
                           "source_price": i.source_price, "service_fee": i.service_fee, "shipping_fee": i.shipping_fee,
                           "final_price": i.final_price, "final_price_syp": i.final_price_syp} for i in pr.items],
                   payments=[{"id": p.id, "amount_syp": p.amount_syp, "method": p.method, "method_label": config.PAYMENT_LABELS.get(p.method, p.method),
                              "status": p.status, "receipt_url": media_url(p.receipt_path), "customer_notes": p.customer_notes,
                              "admin_notes": p.admin_notes, "submitted_at": iso(p.submitted_at), "confirmed_at": iso(p.confirmed_at)} for p in pr.payments],
                   next_status=FORWARD.get(pr.status), statuses=PurchaseRequest.STATUS_LABELS)
    return out


@router.get("/purchase-requests")
def pr_index(request: Request, db: Session = Depends(get_db), _: User = Admin):
    page, per = _page(request)
    cur = CurrencyService(db)
    q = _pr_q().order_by(PurchaseRequest.created_at.desc())
    if request.query_params.get("status"):
        q = q.where(PurchaseRequest.status == request.query_params["status"])
    total = db.scalar(select(func.count()).select_from(q.order_by(None).subquery())) or 0
    rows = db.scalars(q.limit(per).offset((page - 1) * per)).all()
    return {"data": [_ser_admin_pr(r, cur) for r in rows], "meta": paginate(total, page, per), "statuses": PurchaseRequest.STATUS_LABELS}


def _pr_or_404(db: Session, pid: int) -> PurchaseRequest:
    pr = db.scalar(_pr_q().where(PurchaseRequest.id == pid))
    if not pr:
        raise HTTPException(404, detail="غير موجود")
    return pr


@router.get("/purchase-requests/{pid}")
def pr_show(pid: int, db: Session = Depends(get_db), _: User = Admin):
    return _ser_admin_pr(_pr_or_404(db, pid), CurrencyService(db), detail=True)


@router.put("/purchase-requests/{pid}/quote")
def pr_quote(pid: int, body: dict, db: Session = Depends(get_db), _: User = Admin):
    pr = _pr_or_404(db, pid)
    cur = CurrencyService(db)
    rate = cur.rate
    est = coerce("float", body.get("estimated_price"))
    fin = coerce("float", body.get("final_price"))
    if est is not None:
        pr.estimated_price = est
    if fin is not None:
        pr.final_price = fin
    est_v, fin_v = float(pr.estimated_price or 0), float(pr.final_price or 0)
    pr.estimated_price_syp = cur.aed_to_syp(est_v, rate) if est_v > 0 else None
    pr.final_price_syp = cur.aed_to_syp(fin_v, rate) if fin_v > 0 else None
    pr.exchange_rate, pr.quoted_at, pr.status = rate, utcnow(), "quoted"
    if body.get("admin_notes") is not None:
        pr.admin_notes = body["admin_notes"]
    for row in body.get("items") or []:
        item = next((i for i in pr.items if i.id == row.get("id")), None)
        if not item:
            continue
        for f in ("source_price", "service_fee", "shipping_fee", "final_price"):
            v = coerce("float", row.get(f))
            if v is not None:
                setattr(item, f, v)
        if item.final_price and item.final_price > 0:
            item.final_price_syp = cur.aed_to_syp(float(item.final_price), rate)
    db.commit()
    Notifier(db).notify_external_status(pr)
    return {"ok": True, "message": "تم حفظ عرض السعر وإرساله للزبون.", **_ser_admin_pr(_pr_or_404(db, pid), cur, detail=True)}


@router.patch("/purchase-requests/{pid}/status")
def pr_status(pid: int, body: dict, db: Session = Depends(get_db), _: User = Admin):
    pr = _pr_or_404(db, pid)
    status = body.get("status")
    if pr.status in TERMINAL:
        raise validation_error(status=f"الطلب في حالة نهائية ({pr.status}) ولا يمكن تغييرها.")
    if status not in ("cancelled", "rejected") and FORWARD.get(pr.status) != status:
        raise validation_error(status=f"لا يمكن نقل الطلب من '{pr.status}' إلى '{status}'.")
    pr.status = status
    db.commit()
    Notifier(db).notify_external_status(pr)
    return {"ok": True, "message": "تم تحديث الحالة.", **_ser_admin_pr(_pr_or_404(db, pid), CurrencyService(db), detail=True)}


@router.post("/purchase-requests/{pid}/confirm-payment")
def pr_confirm_payment(pid: int, db: Session = Depends(get_db), me: User = Admin):
    pr = _pr_or_404(db, pid)
    pay = pr.payments[-1] if pr.payments else None
    if not pay or pay.status != "submitted":
        raise HTTPException(422, detail="لا توجد دفعة بانتظار التأكيد.")
    pay.status, pay.confirmed_at, pay.confirmed_by = "confirmed", utcnow(), me.id
    pr.status = "paid"
    db.commit()
    Notifier(db).notify_external_status(pr)
    return {"ok": True, "message": "تم تأكيد الدفع — الطلب أصبح «مدفوع» ويمكن إضافته لدفعة شراء.", **_ser_admin_pr(_pr_or_404(db, pid), CurrencyService(db), detail=True)}


@router.post("/purchase-requests/{pid}/reject-payment")
def pr_reject_payment(pid: int, db: Session = Depends(get_db), me: User = Admin):
    pr = _pr_or_404(db, pid)
    pay = pr.payments[-1] if pr.payments else None
    if not pay or pay.status != "submitted":
        raise HTTPException(422, detail="لا توجد دفعة بانتظار التأكيد.")
    pay.status, pay.admin_notes = "rejected", f"رُفض بواسطة {me.name} في {datetime.now():%Y-%m-%d %H:%M}"
    db.commit()
    return {"ok": True, "message": "تم رفض الدفعة — يمكن للعميل إرسال دفعة جديدة.", **_ser_admin_pr(_pr_or_404(db, pid), CurrencyService(db), detail=True)}


# ───────────────────────────── procurement batches ─────────────────────────────
def _ser_batch(b: ProcurementBatch, cur: CurrencyService | None = None, detail: bool = False) -> dict:
    out = {"id": b.id, "reference": b.reference, "title": b.title, "status": b.status, "status_label": ProcurementBatch.STATUS_LABELS.get(b.status, b.status),
           "total_aed": b.total_aed, "external_order_ref": b.external_order_ref, "notes": b.notes, "purchased_at": iso(b.purchased_at),
           "requests_count": len(b.purchase_requests), "created_at": iso(b.created_at),
           "requests_total_aed": float(sum((p.final_price or 0) for p in b.purchase_requests))}
    if detail:
        out["requests"] = [{"id": p.id, "status": p.status, "status_label": PurchaseRequest.STATUS_LABELS.get(p.status, p.status),
                            "customer": p.customer.name if p.customer else None, "platform": p.platform.name if p.platform else None,
                            "final_price": p.final_price} for p in b.purchase_requests]
    return out


@router.get("/procurement-batches")
def batches_index(request: Request, db: Session = Depends(get_db), _: User = Admin):
    page, per = _page(request)
    q = select(ProcurementBatch).options(selectinload(ProcurementBatch.purchase_requests)).order_by(ProcurementBatch.created_at.desc())
    total = db.scalar(select(func.count(ProcurementBatch.id))) or 0
    return {"data": [_ser_batch(b) for b in db.scalars(q.limit(per).offset((page - 1) * per))], "meta": paginate(total, page, per),
            "statuses": ProcurementBatch.STATUS_LABELS}


@router.post("/procurement-batches", status_code=201)
def batches_create(body: dict, db: Session = Depends(get_db), _: User = Admin):
    title = str(body.get("title") or "").strip()
    if not title:
        raise validation_error(title="العنوان مطلوب.")
    n = (db.scalar(select(func.count(ProcurementBatch.id)).where(func.date(ProcurementBatch.created_at) == utcnow().date().isoformat())) or 0) + 1
    b = ProcurementBatch(reference=f"BATCH-{utcnow():%Y%m%d}-{n:03d}", title=title, notes=body.get("notes"), status="open")
    db.add(b)
    db.commit()
    return _ser_batch(b, detail=True)


def _batch_q():
    return select(ProcurementBatch).options(selectinload(ProcurementBatch.purchase_requests).selectinload(PurchaseRequest.customer),
                                            selectinload(ProcurementBatch.purchase_requests).selectinload(PurchaseRequest.platform))


@router.get("/procurement-batches/{bid}")
def batches_show(bid: int, db: Session = Depends(get_db), _: User = Admin):
    b = db.scalar(_batch_q().where(ProcurementBatch.id == bid))
    if not b:
        raise HTTPException(404, detail="غير موجود")
    avail = db.scalars(_pr_q().where(PurchaseRequest.procurement_batch_id.is_(None), PurchaseRequest.status.in_(["customer_approved", "paid"]))
                       .order_by(PurchaseRequest.created_at.desc())).all()
    return {**_ser_batch(b, detail=True), "available_requests": [_ser_admin_pr(p, CurrencyService(db)) for p in avail],
            "statuses": ProcurementBatch.STATUS_LABELS}


@router.patch("/procurement-batches/{bid}")
def batches_update(bid: int, body: dict, db: Session = Depends(get_db), _: User = Admin):
    b = db.scalar(_batch_q().where(ProcurementBatch.id == bid))
    if not b:
        raise HTTPException(404, detail="غير موجود")
    if body.get("status") not in ProcurementBatch.STATUSES:
        raise validation_error(status="الحالة غير صالحة.")
    b.title = body.get("title") or b.title
    b.status, b.total_aed = body["status"], coerce("float", body.get("total_aed"))
    b.external_order_ref, b.notes = body.get("external_order_ref"), body.get("notes")
    if body["status"] == "purchased" and not b.purchased_at:
        b.purchased_at = utcnow()
    if body["status"] == "purchasing":
        for p in b.purchase_requests:
            p.status = "purchasing"
    if body["status"] in ("purchased", "shipped"):
        for p in b.purchase_requests:
            p.status = "purchased"
    db.commit()
    return {"ok": True, "message": "تم تحديث الدفعة.", **_ser_batch(b, detail=True)}


@router.post("/procurement-batches/{bid}/add/{pid}")
def batches_add(bid: int, pid: int, db: Session = Depends(get_db), _: User = Admin):
    b, pr = db.get(ProcurementBatch, bid), db.get(PurchaseRequest, pid)
    if not b or not pr:
        raise HTTPException(404, detail="غير موجود")
    if b.status != "open":
        raise HTTPException(422, detail="الدفعة مغلقة — لا يمكن إضافة طلبات.")
    if pr.procurement_batch_id is not None or pr.status not in ("customer_approved", "paid"):
        raise HTTPException(422, detail="هذا الطلب غير متاح للإضافة (يجب موافقة/دفع وبدون دفعة أخرى).")
    pr.procurement_batch_id = b.id
    db.commit()
    return {"ok": True, "message": f"تم إضافة طلب #{pr.id} للدفعة."}


@router.post("/procurement-batches/{bid}/remove/{pid}")
def batches_remove(bid: int, pid: int, db: Session = Depends(get_db), _: User = Admin):
    b, pr = db.get(ProcurementBatch, bid), db.get(PurchaseRequest, pid)
    if not b or not pr or pr.procurement_batch_id != b.id:
        raise HTTPException(422, detail="الطلب ليس في هذه الدفعة.")
    if b.status != "open":
        raise HTTPException(422, detail="لا يمكن إزالة طلبات بعد بدء الشراء.")
    pr.procurement_batch_id = None
    db.commit()
    return {"ok": True, "message": "تم إزالة الطلب من الدفعة."}


# ───────────────────────────── exchange rate / settings / pricing ─────────────────────────────
@router.get("/exchange-rate")
def rate_show(db: Session = Depends(get_db), _: User = Admin):
    cur = CurrencyService(db)
    hist = db.scalars(select(ExchangeRate).where(ExchangeRate.from_currency == "AED", ExchangeRate.to_currency == "SYP")
                      .order_by(ExchangeRate.id.desc()).limit(15)).all()
    return {"rate": cur.rate, "product_fee_aed": cur.product_fee_aed, "accessory_fee_aed": cur.accessory_fee_aed,
            "history": [{"id": h.id, "rate": h.rate, "product_fee_aed": h.product_fee_aed, "accessory_fee_aed": h.accessory_fee_aed,
                         "is_current": h.is_current, "notes": h.notes, "created_at": iso(h.created_at)} for h in hist]}


@router.put("/exchange-rate")
def rate_update(body: dict, db: Session = Depends(get_db), me: User = Admin):
    rate, pf, af = coerce("float", body.get("rate")), coerce("float", body.get("product_fee_aed")), coerce("float", body.get("accessory_fee_aed"))
    if rate is None or rate < 1:
        raise validation_error(rate="سعر الصرف غير صالح.")
    if pf is None or af is None or pf < 0 or af < 0:
        raise validation_error(product_fee_aed="الرسوم غير صالحة.")
    cur = CurrencyService(db)
    if abs(rate - cur.rate) > 0.0001 or not current_rate_row(db):
        set_current_rate(db, rate, body.get("notes"), pf, af, me.id)
    else:
        row = current_rate_row(db)
        row.product_fee_aed, row.accessory_fee_aed = pf, af
        db.commit()
    return {"ok": True, "message": f"تم الحفظ: 1 د.إ = {rate:,.0f} ل.س · منتج +{pf:,.0f} ل.س · إكسسوار +{af:,.0f} ل.س"}


@router.get("/settings")
def settings_show(db: Session = Depends(get_db), _: User = Admin):
    st = StoreSettings(db)
    s = st.all()
    return {"settings": s, "payment_methods": config.PAYMENT_METHODS, "payment_methods_enabled": s.get("payment_methods_enabled", list(config.PAYMENT_METHODS)),
            "home_sections": st.home_sections(), "home_section_limit": st.home_section_limit(), "review_rewards": st.review_rewards(),
            "return_days_default": st.return_days_default(), "exchange_days_default": st.exchange_days_default(),
            "instructions": config.PAYMENT_INSTRUCTIONS}


@router.put("/settings")
def settings_update(body: dict, db: Session = Depends(get_db), _: User = Admin):
    st = StoreSettings(db)
    s = st.all()
    for f in ("store_name", "whatsapp_support", "display_currency", "default_delivery_fee", "syriatel_number", "mtn_number", "sham_number",
              "bank_iban", "bank_holder"):
        if f in body:
            s[f] = body[f]
    for f in ("maintenance_mode", "show_out_of_stock", "allow_guest_cart", "show_prices_in_syp"):
        if f in body:
            s[f] = to_bool(body[f])
    if "payment_methods" in body:
        s["payment_methods_enabled"] = [m for m in body["payment_methods"] if m in config.PAYMENT_METHODS]
    if "home_sections" in body:
        posted = body["home_sections"] or {}
        s["home_sections"] = {k: {"enabled": to_bool((posted.get(k) or {}).get("enabled", False)),
                                  "eyebrow": str((posted.get(k) or {}).get("eyebrow") or d["eyebrow"]).strip() or d["eyebrow"],
                                  "title": str((posted.get(k) or {}).get("title") or d["title"]).strip() or d["title"]}
                              for k, d in DEFAULT_HOME_SECTIONS.items()}
    if "home_section_limit" in body:
        s["home_section_limit"] = max(4, min(24, int(body["home_section_limit"] or 8)))
    for f, default in (("review_reward_text_syp", 500), ("review_reward_photo_syp", 1000)):
        if f in body:
            s[f] = max(0, int(coerce("int", body[f]) or default))
    for f in ("return_days_default", "exchange_days_default"):
        if f in body:
            s[f] = max(1, min(90, int(coerce("int", body[f]) or 7)))
    st.put(s)
    return {"ok": True, "message": "تم حفظ الإعدادات بنجاح."}


@router.get("/express-pricing")
def pricing_show(db: Session = Depends(get_db), _: User = Admin):
    return ex.errand_pricing(db)


@router.put("/express-pricing")
def pricing_update(body: dict, db: Session = Depends(get_db), _: User = Admin):
    cur = ex.errand_pricing(db)
    loc = cur["local_errand"]
    ints = {"local_base_fee": ("local_errand", "base_fee_syp"), "local_per_item": ("local_errand", "per_item_syp")}
    for k, (a, b) in ints.items():
        if k in body:
            cur[a][b] = int(coerce("int", body[k]) or 0)
    if "local_urgent_multiplier" in body:
        m = float(coerce("float", body["local_urgent_multiplier"]) or 1.35)
        if not 1 <= m <= 3:
            raise validation_error(local_urgent_multiplier="المضاعف بين 1 و 3.")
        loc["urgent_multiplier"] = m
    for cat in ("grocery", "pharmacy", "produce", "household", "other"):
        if body.get(f"cat_{cat}") not in (None, ""):
            loc["category_fees"][cat] = int(coerce("int", body[f"cat_{cat}"]))
    if "same_governorate_fee" in body:
        cur["same_governorate_fee_syp"] = int(coerce("int", body["same_governorate_fee"]) or 0)
    if "default_inter_fee" in body:
        cur["default_inter_governorate_fee_syp"] = int(coerce("int", body["default_inter_fee"]) or 0)
    for size in ("small", "medium", "large", "unknown"):
        if f"size_{size}" in body:
            cur["parcel_sizes"][size] = int(coerce("int", body[f"size_{size}"]) or 0)
    if "routes" in body:
        cur["governorate_routes"] = [{"from": str(r["from"]).strip(), "to": str(r["to"]).strip(), "fee_syp": int(coerce("int", r["fee_syp"]) or 0),
                                      "carrier": r.get("carrier") or "qadmous"} for r in body["routes"]
                                     if r.get("from") and r.get("to") and r.get("fee_syp") not in (None, "")]
    for c in cur["carriers"]:
        if f"carrier_{c['key']}_available" in body:
            c["available"] = to_bool(body[f"carrier_{c['key']}_available"])
        if body.get(f"carrier_{c['key']}_markup") not in (None, ""):
            c["fee_markup_syp"] = int(coerce("int", body[f"carrier_{c['key']}_markup"]))
    ex.save_errand_pricing(db, cur)
    return {"ok": True, "message": "تم حفظ تسعير على بابك.", **cur}


# ───────────────────────────── returns / reviews / Q&A moderation ─────────────────────────────
def _ret_q():
    return select(ReturnExchangeRequest).options(selectinload(ReturnExchangeRequest.user), selectinload(ReturnExchangeRequest.product),
                                                 selectinload(ReturnExchangeRequest.order_item))


@router.get("/returns")
def returns_index(request: Request, db: Session = Depends(get_db), _: User = Admin):
    page, per = _page(request, 20)
    q = _ret_q().order_by(ReturnExchangeRequest.id.desc())
    qp = request.query_params
    for f in ("status", "type"):
        if qp.get(f):
            q = q.where(getattr(ReturnExchangeRequest, f) == qp[f])
    total = db.scalar(select(func.count()).select_from(q.order_by(None).subquery())) or 0
    pol = ReturnExchangePolicy(db)
    rows = db.scalars(q.limit(per).offset((page - 1) * per)).all()
    return {"data": [{**pol.serialize(r), "customer": {"id": r.user.id, "name": r.user.name, "phone": r.user.phone}, "admin_notes": r.admin_notes}
                     for r in rows], "meta": paginate(total, page, per)}


@router.get("/returns/{rid}")
def returns_show(rid: int, db: Session = Depends(get_db), _: User = Admin):
    r = db.scalar(_ret_q().where(ReturnExchangeRequest.id == rid))
    if not r:
        raise HTTPException(404, detail="غير موجود")
    return {**ReturnExchangePolicy(db).serialize(r), "customer": {"id": r.user.id, "name": r.user.name, "phone": r.user.phone},
            "admin_notes": r.admin_notes, "refund_amount": r.refund_amount, "refund_status": r.refund_status}


@router.patch("/returns/{rid}")
def returns_update(rid: int, body: dict, db: Session = Depends(get_db), me: User = Admin):
    r = db.scalar(_ret_q().where(ReturnExchangeRequest.id == rid))
    if not r:
        raise HTTPException(404, detail="غير موجود")
    if body.get("status") in ("pending", "approved", "rejected", "completed"):
        r.status = body["status"]
        if r.status == "rejected":
            r.track_status = "rejected"
        elif r.status == "approved" and r.track_status in ("requested", "pickup_scheduled"):
            r.track_status = "approved"
        elif r.status == "completed":
            r.track_status = "completed"
    if body.get("track_status") in ("requested", "pickup_scheduled", "in_transit", "received", "approved", "completed", "rejected"):
        r.track_status = body["track_status"]
    if "admin_notes" in body:
        r.admin_notes = body["admin_notes"]
    rs = body.get("refund_status")
    if rs in ("requested", "approved", "processing", "refunded") and r.type == "return":
        if rs == "refunded" and r.refund_status != "refunded" and r.refund_method == "store_credit":
            rate = CurrencyService(db).rate
            syp = int(round(float(r.refund_amount or 0) * rate))
            if syp > 0:
                credit_credit(db, r.user, syp, StoreCreditTransaction.TYPE_REFUND, r, f"استرداد إرجاع #{r.id}", me.id)
        r.refund_status = rs
        now = utcnow()
        if rs == "approved":
            r.refund_approved_at = now
        elif rs == "processing":
            r.refund_processing_at = now
        elif rs == "refunded":
            r.refunded_at = now
    db.commit()
    return {"ok": True, **ReturnExchangePolicy(db).serialize(r)}


@router.get("/reviews")
def reviews_index(request: Request, db: Session = Depends(get_db), _: User = Admin):
    page, per = _page(request, 20)
    q = select(ProductReview).options(selectinload(ProductReview.user), selectinload(ProductReview.product)).order_by(ProductReview.id.desc())
    total = db.scalar(select(func.count(ProductReview.id))) or 0
    return {"data": [{**ser_review(r), "status": r.status, "product": {"id": r.product.id, "name": r.product.name} if r.product else None,
                      "user_email": r.user.email if r.user else None} for r in db.scalars(q.limit(per).offset((page - 1) * per))],
            "meta": paginate(total, page, per)}


@router.patch("/reviews/{rid}")
def reviews_status(rid: int, body: dict, db: Session = Depends(get_db), _: User = Admin):
    r = db.get(ProductReview, rid)
    if not r:
        raise HTTPException(404, detail="غير موجود")
    if body.get("status") in ("approved", "hidden"):
        r.status = body["status"]
        db.commit()
        if r.product:
            recalculate_rating(db, r.product)
    return {"ok": True, "status": r.status}


@router.get("/questions")
def questions_index(request: Request, db: Session = Depends(get_db), _: User = Admin):
    unanswered = request.query_params.get("unanswered") == "1"
    pq = select(ProductQuestion).options(selectinload(ProductQuestion.user), selectinload(ProductQuestion.product)).order_by(ProductQuestion.id.desc()).limit(100)
    eq = select(ExpressQuestion).options(selectinload(ExpressQuestion.user), selectinload(ExpressQuestion.item)).order_by(ExpressQuestion.id.desc()).limit(100)
    if unanswered:
        pq, eq = pq.where(ProductQuestion.answer.is_(None)), eq.where(ExpressQuestion.answer.is_(None))
    rows = [{"kind": "product", "id": q.id, "question": q.question, "answer": q.answer, "user": q.user.name if q.user else None,
             "target": q.product.name if q.product else None, "created_at": iso(q.created_at)} for q in db.scalars(pq)]
    rows += [{"kind": "express", "id": q.id, "question": q.question, "answer": q.answer, "user": q.user.name if q.user else None,
              "target": q.item.name if q.item else None, "created_at": iso(q.created_at)} for q in db.scalars(eq)]
    rows.sort(key=lambda r: r["created_at"] or "", reverse=True)
    return {"data": rows}


@router.post("/questions/{kind}/{qid}/answer")
def question_answer(kind: str, qid: int, body: dict, db: Session = Depends(get_db), me: User = Admin):
    q = db.get(ProductQuestion if kind == "product" else ExpressQuestion, qid)
    if not q:
        raise HTTPException(404, detail="غير موجود")
    ans = str(body.get("answer") or "").strip()
    if not ans:
        raise validation_error(answer="الجواب مطلوب.")
    q.answer, q.answered_at = ans, utcnow()
    if kind == "product":
        q.answered_by = me.id
    db.commit()
    return {"ok": True}


# ───────────────────────────── errands / outbox ─────────────────────────────
@router.get("/errands")
def errands_index(request: Request, db: Session = Depends(get_db), _: User = Admin):
    page, per = _page(request, 20)
    q = select(ExpressErrandRequest).options(selectinload(ExpressErrandRequest.user)).order_by(ExpressErrandRequest.id.desc())
    if request.query_params.get("status"):
        q = q.where(ExpressErrandRequest.status == request.query_params["status"])
    total = db.scalar(select(func.count()).select_from(q.order_by(None).subquery())) or 0
    rows = db.scalars(q.limit(per).offset((page - 1) * per)).all()
    return {"data": [{"id": e.id, "reference": e.reference, "service_type": e.service_type, "category": e.category, "items": e.items,
                      "status": e.status, "urgency": e.urgency, "quote_total_syp": e.quote_total_syp, "contact_phone": e.contact_phone,
                      "delivery_address": e.delivery_address, "customer_note": e.customer_note, "origin_governorate": e.origin_governorate,
                      "origin_details": e.origin_details, "destination_governorate": e.destination_governorate,
                      "parcel_description": e.parcel_description, "parcel_size": e.parcel_size, "shipping_carrier": e.shipping_carrier,
                      "store_name": e.store_name, "budget_syp": e.budget_syp, "customer": e.user.name if e.user else "زائر",
                      "created_at": iso(e.created_at)} for e in rows], "meta": paginate(total, page, per)}


@router.patch("/errands/{eid}")
def errands_update(eid: int, body: dict, db: Session = Depends(get_db), _: User = Admin):
    e = db.get(ExpressErrandRequest, eid)
    if not e:
        raise HTTPException(404, detail="غير موجود")
    if body.get("status") not in ExpressErrandRequest.STATUSES:
        raise validation_error(status="الحالة غير صالحة.")
    e.status = body["status"]
    db.commit()
    return {"ok": True, "status": e.status}


@router.get("/outbox")
def outbox(request: Request, db: Session = Depends(get_db), _: User = Admin):
    page, per = _page(request, 30)
    q = select(MailOutbox).order_by(MailOutbox.id.desc())
    if request.query_params.get("channel"):
        q = q.where(MailOutbox.channel == request.query_params["channel"])
    total = db.scalar(select(func.count()).select_from(q.order_by(None).subquery())) or 0
    return {"data": [{"id": m.id, "channel": m.channel, "to": m.to_address, "subject": m.subject, "body": m.body, "status": m.status,
                      "created_at": iso(m.created_at)} for m in db.scalars(q.limit(per).offset((page - 1) * per))],
            "meta": paginate(total, page, per)}
