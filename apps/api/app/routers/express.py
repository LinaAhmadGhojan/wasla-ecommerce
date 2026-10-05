"""طلباتي (Express) — browse, social (reviews/Q&A/favourites/follows) and errands ('مشوار وشحن')."""
from __future__ import annotations

import secrets
from datetime import datetime

from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, Response, UploadFile
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload

from ..db import get_db
from ..deps import current_user, optional_user
from ..models import (
    Address, ExpressErrandRequest, ExpressFavorite, ExpressOrder, ExpressOrderItem, ExpressMenuItem, ExpressQuestion, ExpressReview, ExpressStore,
    ExpressStoreFollow, User, utcnow,
)
from ..services import express as ex
from ..services.commerce import avatar_letter, credit_credit, masked_identity
from ..services.settings_store import StoreSettings
from ..utils import iso, media_url, money_fmt, save_upload, validation_error

router = APIRouter(prefix="/v1/express", tags=["express"])
SERVICE_TYPES = ("local_errand", "parcel_receive", "parcel_send")


def _cache(response: Response, a: int = 30, b: int = 60) -> None:
    response.headers["Cache-Control"] = f"public, max-age={a}, stale-while-revalidate={b}"


# ── errands (declared first: static paths before /{id}) ──
@router.get("/errands/pricing-config")
def pricing_config(db: Session = Depends(get_db)):
    cfg = ex.errand_pricing(db)
    return {
        "local_errand": cfg.get("local_errand", {}), "parcel_sizes": cfg.get("parcel_sizes", {}),
        "carriers": [{"key": c["key"], "label": c["label"], "available": bool(c.get("available", True)), "badge": c.get("badge")}
                     for c in cfg.get("carriers", [])],
        "same_governorate_fee_syp": cfg.get("same_governorate_fee_syp"),
    }


class QuoteIn(BaseModel):
    service_type: str = Field(pattern="^(local_errand|parcel_receive|parcel_send)$")
    category: str | None = Field(default=None, pattern="^(grocery|pharmacy|produce|household|other)$")
    items_count: int | None = Field(default=None, ge=1, le=40)
    origin_governorate: str | None = Field(default=None, max_length=80)
    destination_governorate: str | None = Field(default=None, max_length=80)
    parcel_size: str | None = Field(default=None, pattern="^(small|medium|large|unknown)$")
    shipping_carrier: str | None = Field(default=None, max_length=32)
    urgency: str | None = Field(default=None, pattern="^(normal|urgent)$")


@router.post("/errands/quote")
def errand_quote(body: QuoteIn, db: Session = Depends(get_db)):
    return ex.quote_errand(db, body.model_dump())


class ErrandItem(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    qty: str | None = Field(default=None, max_length=40)
    note: str | None = Field(default=None, max_length=200)


class ErrandIn(BaseModel):
    service_type: str = Field(pattern="^(local_errand|parcel_receive|parcel_send)$")
    delivery_address: str = Field(min_length=1, max_length=2000)
    contact_phone: str = Field(min_length=1, max_length=32)
    customer_note: str | None = Field(default=None, max_length=2000)
    budget_syp: int | None = Field(default=None, ge=1000, le=50_000_000)
    urgency: str | None = Field(default=None, pattern="^(normal|urgent)$")
    destination_governorate: str | None = Field(default=None, max_length=80)
    origin_governorate: str | None = Field(default=None, max_length=80)
    origin_details: str | None = Field(default=None, max_length=2000)
    parcel_description: str | None = Field(default=None, max_length=2000)
    parcel_size: str | None = Field(default=None, pattern="^(small|medium|large|unknown)$")
    shipping_carrier: str | None = Field(default=None, max_length=32)
    quote_confirmed: bool
    category: str | None = Field(default=None, pattern="^(grocery|pharmacy|produce|household|other)$")
    items: list[ErrandItem] | None = None
    store_preference: str | None = Field(default=None, pattern="^(any|specific)$")
    store_name: str | None = Field(default=None, max_length=200)


@router.post("/errands", status_code=201)
def errand_store(body: ErrandIn, user: User | None = Depends(optional_user), db: Session = Depends(get_db)):
    if not body.quote_confirmed:
        raise validation_error(quote_confirmed="يجب تأكيد عرض السعر قبل الإرسال.")
    st = body.service_type
    if st == "local_errand":
        if not body.category:
            raise validation_error(category="اختاري نوع المشوار.")
        if not body.items:
            raise validation_error(items="أضيفي غرضاً واحداً على الأقل.")
        if not body.store_preference:
            raise validation_error(store_preference="اختاري تفضيل المتجر.")
        if body.store_preference == "specific" and not (body.store_name or "").strip():
            raise validation_error(store_name="اسم المتجر مطلوب.")
    if st == "parcel_receive":
        for f, msg in (("origin_governorate", "محافظة المرسل مطلوبة."), ("origin_details", "تفاصيل المرسل مطلوبة."),
                       ("destination_governorate", "محافظة الوجهة مطلوبة."), ("parcel_description", "وصف الطرد مطلوب.")):
            if not getattr(body, f):
                raise validation_error(**{f: msg})
    if st == "parcel_send":
        for f, msg in (("origin_governorate", "محافظة المرسل مطلوبة."), ("destination_governorate", "محافظة الوجهة مطلوبة."),
                       ("parcel_description", "وصف الطرد مطلوب.")):
            if not getattr(body, f):
                raise validation_error(**{f: msg})
    items = [{"name": i.name.strip(), "qty": (i.qty or "1").strip(), "note": (i.note or "").strip() or None} for i in (body.items or [])] \
        if st == "local_errand" else []
    quote = ex.quote_errand(db, {
        "service_type": st, "category": body.category or "other", "items_count": len(items) or 1,
        "origin_governorate": body.origin_governorate, "destination_governorate": body.destination_governorate,
        "parcel_size": body.parcel_size or "unknown", "shipping_carrier": body.shipping_carrier, "urgency": body.urgency or "normal"})
    if not quote["carrier_available"] and st in ("parcel_receive", "parcel_send"):
        raise validation_error(shipping_carrier="شركة الشحن المختارة غير متاحة حالياً.")
    prefix = {"parcel_receive": "RCV", "parcel_send": "SND"}.get(st, "MSH")

    def ref() -> str:
        return f"{prefix}-{datetime.utcnow():%y%m%d}-{secrets.token_hex(3)[:5].upper()}"

    reference = ref()
    while db.scalar(select(ExpressErrandRequest.id).where(ExpressErrandRequest.reference == reference)):
        reference = ref()
    message = {"parcel_receive": f"تم تأكيد طلب استلام الطرد — المبلغ {quote['total_label']} للخدمة والشحن.",
               "parcel_send": f"تم تأكيد إرسال الطرد — {quote['total_label']} للشحن."}.get(
        st, f"تم تأكيد المشوار — {quote['total_label']} لأجور الخدمة والتوصيل.")
    row = ExpressErrandRequest(
        user_id=user.id if user else None, reference=reference, service_type=st, category=body.category or "other", items=items,
        store_preference=body.store_preference or "any", store_name=body.store_name, origin_governorate=body.origin_governorate,
        origin_details=(body.origin_details or "").strip() or None, destination_governorate=body.destination_governorate,
        parcel_description=(body.parcel_description or "").strip() or None, parcel_size=body.parcel_size or "unknown",
        delivery_address=body.delivery_address.strip(), contact_phone=body.contact_phone.strip(),
        customer_note=(body.customer_note or "").strip() or None, budget_syp=body.budget_syp, urgency=body.urgency or "normal",
        quote_total_syp=quote["total_syp"], quote_breakdown=quote, shipping_carrier=quote.get("shipping_carrier"),
        quote_confirmed_at=utcnow(), status="pending")
    db.add(row)
    db.commit()
    from ..services.notifier import Notifier
    Notifier(db).push_admin("errand_new", f"طلب مشوار جديد {row.reference}", f"{quote['total_label']} · {st}", None,
                            "/admin/errands", {"errand_id": row.id})
    return {"id": row.id, "reference": row.reference, "service_type": row.service_type, "status": row.status, "quote": quote, "message": message}


@router.get("/errands/mine")
def errands_mine(user: User = Depends(current_user), db: Session = Depends(get_db)):
    labels = {"local_errand": "مشوار", "parcel_receive": "استلام طرد", "parcel_send": "إرسال طرد"}
    rows = db.scalars(select(ExpressErrandRequest).where(ExpressErrandRequest.user_id == user.id)
                      .order_by(ExpressErrandRequest.created_at.desc()).limit(30)).all()
    return {"data": [{
        "id": r.id, "reference": r.reference, "service_type": r.service_type, "service_label": labels.get(r.service_type, r.service_type),
        "category": r.category, "items_count": len(r.items or []), "origin_governorate": r.origin_governorate,
        "destination_governorate": r.destination_governorate, "quote_total_syp": r.quote_total_syp, "status": r.status,
        "urgency": r.urgency, "created_at": iso(r.created_at)} for r in rows]}


# ── browse ──
@router.get("")
def express_index(request: Request, response: Response, db: Session = Depends(get_db)):
    _cache(response)
    return ex.ExpressBrowse(db).browse(dict(request.query_params))


@router.get("/facets")
def express_facets(response: Response, db: Session = Depends(get_db)):
    _cache(response, 60, 120)
    return ex.ExpressBrowse(db).facets()


@router.get("/stores/{store_id}")
def show_store(store_id: int, response: Response, tab: str | None = None, db: Session = Depends(get_db)):
    data = ex.ExpressBrowse(db).store(store_id, tab)
    if data is None:
        raise HTTPException(404, detail="المتجر غير موجود")
    _cache(response)
    return data


@router.get("/items/{item_id}")
def show_item(item_id: int, response: Response, db: Session = Depends(get_db)):
    data = ex.ExpressBrowse(db).item(item_id)
    if data is None:
        raise HTTPException(404, detail="الطبق غير موجود")
    _cache(response)
    return data


@router.get("/items/{item_id}/similar")
def similar(item_id: int, response: Response, db: Session = Depends(get_db)):
    _cache(response)
    return ex.ExpressBrowse(db).similar(item_id)


# ── social ──
def _item_or_404(db: Session, item_id: int) -> ExpressMenuItem:
    item = db.get(ExpressMenuItem, item_id)
    if not item:
        raise HTTPException(404, detail="الطبق غير موجود")
    return item


def _ser_review(r: ExpressReview) -> dict:
    return {"id": r.id, "rating": r.rating, "body": r.body, "image_url": media_url(r.image_path),
            "masked_identity": masked_identity(r.user), "avatar_letter": avatar_letter(r.user),
            "created_at": iso(r.created_at), "reward_syp": r.reward_syp}


@router.get("/items/{item_id}/reviews")
def item_reviews(item_id: int, sort: str = "newest", page: int = 1, user: User | None = Depends(optional_user), db: Session = Depends(get_db)):
    item = _item_or_404(db, item_id)
    q = select(ExpressReview).options(selectinload(ExpressReview.user)).where(
        ExpressReview.express_menu_item_id == item.id, ExpressReview.status == "approved")
    q = q.order_by(ExpressReview.rating.desc(), ExpressReview.created_at.desc()) if sort == "highest" else q.order_by(ExpressReview.created_at.desc())
    total = db.scalar(select(func.count()).select_from(q.order_by(None).subquery())) or 0
    rows = db.scalars(q.limit(12).offset((page - 1) * 12)).all()
    can = bool(user) and not db.scalar(select(ExpressReview.id).where(ExpressReview.user_id == user.id, ExpressReview.express_menu_item_id == item.id))
    return {"summary": {"average": float(item.rating or 0), "count": int(item.total_reviews or 0), "label": "تقييم طلباتي"},
            "rewards": StoreSettings(db).review_rewards(), "can_review": can,
            "reviews": {"data": [_ser_review(r) for r in rows], "current_page": page, "last_page": max(1, -(-total // 12)), "total": total}}


def _recalc(db: Session, model, key, owner) -> None:
    avg, cnt = db.execute(select(func.avg(ExpressReview.rating), func.count(ExpressReview.id)).where(
        key == owner.id, ExpressReview.status == "approved")).one()
    owner.rating, owner.total_reviews = round(float(avg or 0), 2), int(cnt or 0)


@router.post("/items/{item_id}/reviews", status_code=201)
async def store_review(item_id: int, rating: int = Form(..., ge=1, le=5), body: str | None = Form(default=None),
                       image: UploadFile | None = File(default=None), user: User = Depends(current_user), db: Session = Depends(get_db)):
    item = _item_or_404(db, item_id)
    if db.scalar(select(ExpressReview.id).where(ExpressReview.user_id == user.id, ExpressReview.express_menu_item_id == item.id)):
        raise HTTPException(422, detail="قيّمتِ هذا الطبق مسبقاً.")
    path = await save_upload(image, "express-reviews") if image and image.filename else None
    rewards = StoreSettings(db).review_rewards()
    reward = int(rewards["with_photo_syp"] if path else rewards["text_syp"])
    if not (body or "").strip() and not path:
        reward = 0
    review = ExpressReview(user_id=user.id, express_menu_item_id=item.id, express_store_id=item.express_store_id, rating=rating,
                           body=(body or "").strip() or None, image_path=path, reward_syp=reward, status="approved")
    db.add(review)
    db.flush()
    if reward > 0:
        credit_credit(db, user, reward, "review_reward", review, f"مكافأة تقييم طبق #{item.id}")
    _recalc(db, ExpressReview, ExpressReview.express_menu_item_id, item)
    if item.store:
        _recalc(db, ExpressReview, ExpressReview.express_store_id, item.store)
    db.commit()
    return {"ok": True, "message": f"شكراً لتقييمك! أُضيف {reward:,} ل.س لرصيدك." if reward > 0 else "شكراً لتقييمك!",
            "review": _ser_review(review),
            "summary": {"average": float(item.rating), "count": int(item.total_reviews), "label": "تقييم طلباتي"}}


@router.get("/items/{item_id}/questions")
def item_questions(item_id: int, db: Session = Depends(get_db)):
    rows = db.scalars(select(ExpressQuestion).where(ExpressQuestion.express_menu_item_id == item_id, ExpressQuestion.is_public.is_(True),
                                                    ExpressQuestion.answer.is_not(None)).order_by(ExpressQuestion.id.desc()).limit(50)).all()
    return {"questions": [{"id": q.id, "question": q.question, "answer": q.answer, "answered_at": iso(q.answered_at),
                           "created_at": iso(q.created_at)} for q in rows]}


class QuestionIn(BaseModel):
    question: str = Field(min_length=5, max_length=1000)


@router.post("/items/{item_id}/questions", status_code=201)
def ask(item_id: int, body: QuestionIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    item = _item_or_404(db, item_id)
    row = ExpressQuestion(express_menu_item_id=item.id, user_id=user.id, question=body.question, is_public=True)
    db.add(row)
    db.commit()
    return {"ok": True, "message": "تم إرسال سؤالك. سيظهر بعد رد المتجر.", "id": row.id}


@router.get("/items/{item_id}/favorite-status")
def favorite_status(item_id: int, user: User | None = Depends(optional_user), db: Session = Depends(get_db)):
    wished = bool(user and db.scalar(select(ExpressFavorite.id).where(ExpressFavorite.user_id == user.id, ExpressFavorite.express_menu_item_id == item_id)))
    return {"wished": wished}


@router.post("/items/{item_id}/favorite")
def favorite(item_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    _item_or_404(db, item_id)
    if not db.scalar(select(ExpressFavorite.id).where(ExpressFavorite.user_id == user.id, ExpressFavorite.express_menu_item_id == item_id)):
        db.add(ExpressFavorite(user_id=user.id, express_menu_item_id=item_id))
        db.commit()
    return {"ok": True, "wished": True}


@router.delete("/items/{item_id}/favorite")
def unfavorite(item_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    db.query(ExpressFavorite).filter(ExpressFavorite.user_id == user.id, ExpressFavorite.express_menu_item_id == item_id).delete()
    db.commit()
    return {"ok": True, "wished": False}


@router.get("/favorites")
def my_favorites(user: User = Depends(current_user), db: Session = Depends(get_db)):
    rows = db.scalars(select(ExpressFavorite).options(selectinload(ExpressFavorite.item).selectinload(ExpressMenuItem.store).selectinload(ExpressStore.category),
                                                      selectinload(ExpressFavorite.item).selectinload(ExpressMenuItem.category))
                      .where(ExpressFavorite.user_id == user.id).order_by(ExpressFavorite.id.desc())).all()
    return {"items": [ex.ser_item(r.item) for r in rows if r.item and r.item.is_active]}


@router.get("/stores/{store_id}/follow-status")
def follow_status(store_id: int, user: User | None = Depends(optional_user), db: Session = Depends(get_db)):
    following = bool(user and db.scalar(select(ExpressStoreFollow.id).where(ExpressStoreFollow.user_id == user.id, ExpressStoreFollow.express_store_id == store_id)))
    return {"following": following, "followers_count": db.scalar(select(func.count(ExpressStoreFollow.id)).where(ExpressStoreFollow.express_store_id == store_id)) or 0}


@router.post("/stores/{store_id}/follow")
def follow(store_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    if not db.get(ExpressStore, store_id):
        raise HTTPException(404, detail="المتجر غير موجود")
    if not db.scalar(select(ExpressStoreFollow.id).where(ExpressStoreFollow.user_id == user.id, ExpressStoreFollow.express_store_id == store_id)):
        db.add(ExpressStoreFollow(user_id=user.id, express_store_id=store_id))
        db.commit()
    return {"ok": True, "following": True}


@router.delete("/stores/{store_id}/follow")
def unfollow(store_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    db.query(ExpressStoreFollow).filter(ExpressStoreFollow.user_id == user.id, ExpressStoreFollow.express_store_id == store_id).delete()
    db.commit()
    return {"ok": True, "following": False}


# ── food / grocery orders ──
ORDER_LABELS = {"pending": "بانتظار تأكيد المتجر", "preparing": "قيد التحضير", "out_for_delivery": "مع المندوب",
                "delivered": "تم التسليم", "cancelled": "ملغى"}
ORDER_PROGRESS = {"pending": 15, "preparing": 45, "out_for_delivery": 75, "delivered": 100, "cancelled": 0}


class OrderLine(BaseModel):
    item_id: int
    variant_id: int | None = None
    extra_ids: list[int] = []
    quantity: int = Field(default=1, ge=1, le=50)


class OrderIn(BaseModel):
    items: list[OrderLine] = Field(min_length=1, max_length=60)
    address_id: int | None = None
    delivery_address: str | None = Field(default=None, max_length=2000)
    contact_phone: str | None = Field(default=None, max_length=32)
    customer_note: str | None = Field(default=None, max_length=1000)


def ser_express_order(o: ExpressOrder) -> dict:
    return {
        "id": o.id, "reference": o.reference, "status": o.status, "status_label": ORDER_LABELS.get(o.status, o.status),
        "progress_percent": ORDER_PROGRESS.get(o.status, 0),
        "store": {"id": o.store.id, "name": o.store.store_name, "image": media_url(o.store.banner or o.store.logo)} if o.store else None,
        "items": [{"id": i.id, "name": i.name, "option_label": i.option_label, "image": i.image, "quantity": i.quantity,
                   "unit_price_syp": i.unit_price_syp, "line_total_syp": i.unit_price_syp * i.quantity} for i in o.items],
        "subtotal_syp": o.subtotal_syp, "delivery_fee_syp": o.delivery_fee_syp, "total_syp": o.total_syp,
        "payment_method": o.payment_method, "payment_label": "الدفع عند الاستلام", "delivery_address": o.delivery_address,
        "contact_phone": o.contact_phone, "latitude": o.latitude, "longitude": o.longitude, "customer_note": o.customer_note,
        "cancel_reason": o.cancel_reason, "can_cancel": o.status == "pending", "created_at": iso(o.created_at),
        "delivered_at": iso(o.delivered_at),
    }


@router.post("/orders", status_code=201)
def place_order(body: OrderIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    addr = None
    if body.address_id:
        addr = db.get(Address, body.address_id)
        if not addr or addr.user_id != user.id:
            raise validation_error(address_id="العنوان غير صالح.")
    text = (f"{addr.street_address}، {addr.city}" + (f" — {addr.state}" if addr.state else "")) if addr else (body.delivery_address or "").strip()
    phone = (addr.phone if addr else None) or (body.contact_phone or "").strip() or (user.phone or "")
    if not text:
        raise validation_error(delivery_address="عنوان التوصيل مطلوب.")
    if not phone:
        raise validation_error(contact_phone="رقم التواصل مطلوب.")
    by_store: dict[int, list] = {}
    for line in body.items:
        item = db.scalar(select(ExpressMenuItem).options(selectinload(ExpressMenuItem.variants), selectinload(ExpressMenuItem.extras),
                                                         selectinload(ExpressMenuItem.store))
                         .where(ExpressMenuItem.id == line.item_id, ExpressMenuItem.is_active.is_(True)))
        if not item or not item.store:
            raise validation_error(items="أحد الأطباق لم يعد متاحاً.")
        if not item.store.is_open:
            raise validation_error(items=f"{item.store.store_name} مغلق حالياً.")
        variant = None
        active_variants = [v for v in item.variants if v.is_active]
        if line.variant_id:
            variant = next((v for v in active_variants if v.id == line.variant_id), None)
            if not variant:
                raise validation_error(items=f"الحجم المختار لـ «{item.name}» غير متاح.")
        elif active_variants:
            variant = next((v for v in active_variants if v.is_default), active_variants[0])
        extras = [e for e in item.extras if e.is_active and e.id in set(line.extra_ids)]
        unit = (variant.effective_price if variant else item.effective_price) + sum(e.price_delta_syp for e in extras)
        parts = [variant.label if variant else None] + [f"{e.group_name}: {e.label}" for e in extras]
        by_store.setdefault(item.express_store_id, []).append((item, line.quantity, unit, " · ".join(p for p in parts if p) or None))
    orders = []
    for store_id, lines in by_store.items():
        store = db.get(ExpressStore, store_id)
        sub = sum(u * q for _, q, u, _ in lines)
        fee = int(store.delivery_fee_syp or 0)
        ref = f"EXP-{datetime.utcnow():%y%m%d}-{secrets.token_hex(3)[:5].upper()}"
        o = ExpressOrder(reference=ref, user_id=user.id, express_store_id=store_id, status="pending", subtotal_syp=sub,
                         delivery_fee_syp=fee, total_syp=sub + fee, delivery_address=text, contact_phone=phone,
                         latitude=addr.latitude if addr else None, longitude=addr.longitude if addr else None,
                         customer_note=(body.customer_note or "").strip() or None)
        for item, q, u, label in lines:
            o.items.append(ExpressOrderItem(express_menu_item_id=item.id, name=item.name, option_label=label,
                                            image=media_url(item.image), quantity=q, unit_price_syp=u))
        db.add(o)
        orders.append(o)
    db.commit()
    from ..services.notifier import Notifier
    for o in orders:
        Notifier(db).push_admin("express_order", f"طلب طعام جديد {o.reference}",
                                f"{o.store.store_name if o.store else ''} · {money_fmt(o.total_syp)}", None,
                                "/admin/express/orders", {"express_order_id": o.id})
    return {"ok": True, "orders": [ser_express_order(o) for o in orders], "message": "وصلنا طلبك! المتجر رح يأكده بأقرب وقت."}


@router.get("/orders/mine")
def orders_mine(user: User = Depends(current_user), db: Session = Depends(get_db)):
    rows = db.scalars(select(ExpressOrder).options(selectinload(ExpressOrder.items), selectinload(ExpressOrder.store))
                      .where(ExpressOrder.user_id == user.id).order_by(ExpressOrder.id.desc()).limit(50)).all()
    return {"data": [ser_express_order(o) for o in rows]}


def _own_express_order(db: Session, user: User, oid: int) -> ExpressOrder:
    o = db.scalar(select(ExpressOrder).options(selectinload(ExpressOrder.items), selectinload(ExpressOrder.store)).where(ExpressOrder.id == oid))
    if not o:
        raise HTTPException(404, detail="Not found")
    if o.user_id != user.id:
        raise HTTPException(403, detail="This action is unauthorized.")
    return o


@router.get("/orders/{oid}")
def order_show(oid: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    return {"order": ser_express_order(_own_express_order(db, user, oid))}


class CancelIn(BaseModel):
    reason: str = Field(min_length=3, max_length=500)


@router.post("/orders/{oid}/cancel")
def order_cancel(oid: int, body: CancelIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    o = _own_express_order(db, user, oid)
    if o.status != "pending":
        raise validation_error(status="لا يمكن إلغاء الطلب بعد بدء التحضير.")
    o.status, o.cancel_reason = "cancelled", body.reason
    db.commit()
    return {"ok": True, "order": ser_express_order(o)}
