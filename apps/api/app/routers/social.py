"""Wishlist, store follows, Q&A, reviews, returns/exchanges, notifications, device tokens, 'my orders'."""
from __future__ import annotations

from datetime import datetime, timedelta

from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload

from ..config import settings
from ..db import get_db
from ..deps import current_user, optional_user
from ..models import (
    DeviceSighting, DeviceToken, ExpressErrandRequest, ExpressOrder, Notification, Order, OrderItem, Product, ProductQuestion,
    ProductReview, ReturnExchangeRequest, StoreFollow, User, Vendor, Wishlist, WishlistList, utcnow,
)
from ..security import hash_value
from ..services import delivery as dl
from ..services.commerce import create_review, ser_review
from ..services.currency import CurrencyService
from ..services.returns import ReturnExchangePolicy
from ..services.serializers import ser_product, sources_label, display_name, source_label
from ..services.settings_store import StoreSettings
from ..utils import iso, media_url, save_upload, slugify, validation_error, ALLOWED_VIDEO

router = APIRouter(prefix="/v1", tags=["social"])


# ───────────────────────────── wishlist ─────────────────────────────
def default_list(db: Session, user: User) -> WishlistList:
    row = db.scalar(select(WishlistList).where(WishlistList.user_id == user.id, WishlistList.is_default.is_(True)))
    if not row:
        row = WishlistList(user_id=user.id, name="مفضلتي", slug="default", is_default=True, sort_order=0)
        db.add(row)
        db.commit()
    return row


def _own_list(db: Session, user: User, list_id: int) -> WishlistList:
    row = db.get(WishlistList, list_id)
    if not row:
        raise HTTPException(404, detail="Not found")
    if row.user_id != user.id:
        raise HTTPException(403, detail="This action is unauthorized.")
    return row


@router.get("/wishlist/lists")
def wishlist_lists(user: User = Depends(current_user), db: Session = Depends(get_db)):
    default_list(db, user)
    rows = db.scalars(select(WishlistList).where(WishlistList.user_id == user.id)
                      .order_by(WishlistList.is_default.desc(), WishlistList.sort_order, WishlistList.id)).all()
    counts = dict(db.execute(select(Wishlist.list_id, func.count(Wishlist.id)).where(Wishlist.user_id == user.id).group_by(Wishlist.list_id)).all())
    return {"lists": [{"id": r.id, "name": r.name, "slug": r.slug, "is_default": r.is_default, "items_count": counts.get(r.id, 0)} for r in rows]}


class ListIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)


@router.post("/wishlist/lists", status_code=201)
def create_list(body: ListIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    default_list(db, user)
    mx = db.scalar(select(func.max(WishlistList.sort_order)).where(WishlistList.user_id == user.id)) or 0
    row = WishlistList(user_id=user.id, name=body.name, slug=slugify(body.name, "list"), is_default=False, sort_order=mx + 1)
    db.add(row)
    db.commit()
    return {"ok": True, "list": {"id": row.id, "name": row.name, "slug": row.slug, "is_default": False, "items_count": 0}}


@router.put("/wishlist/lists/{list_id}")
def rename_list(list_id: int, body: ListIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    row = _own_list(db, user, list_id)
    row.name, row.slug = body.name, slugify(body.name, row.slug or "list")
    db.commit()
    return {"ok": True, "list": {"id": row.id, "name": row.name}}


@router.delete("/wishlist/lists/{list_id}")
def delete_list(list_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    row = _own_list(db, user, list_id)
    if row.is_default:
        raise validation_error(list="لا يمكن حذف القائمة الافتراضية.")
    db.query(Wishlist).filter(Wishlist.list_id == row.id).delete()
    db.delete(row)
    db.commit()
    return {"ok": True}


def _ser_wish(w: Wishlist) -> dict:
    p = w.product
    imgs = p.images if p else []
    return {
        "id": w.id, "list_id": w.list_id, "product_id": w.product_id,
        "product": {
            "id": p.id, "name": p.name, "price": float(p.price), "sale_price": float(p.sale_price) if p.sale_price is not None else None,
            "pricing_kind": "product", "image": media_url(p.image or (imgs[0].path if imgs else None)), "url": f"/product/{p.id}",
            "brand": p.brand.name if p.brand else None, "vendor_id": p.vendor_id,
            "in_stock": (not p.variants) or any(v.stock_qty > 0 for v in p.variants),
            "default_variant_id": next((v.id for v in p.variants if v.stock_qty > 0), p.variants[0].id if p.variants else None),
        } if p else None,
    }


@router.get("/wishlist")
def wishlist_index(list_id: int | None = None, user: User = Depends(current_user), db: Session = Depends(get_db)):
    default = default_list(db, user)
    lst = _own_list(db, user, list_id or default.id)
    rows = db.scalars(select(Wishlist).options(selectinload(Wishlist.product).selectinload(Product.images),
                                               selectinload(Wishlist.product).selectinload(Product.brand),
                                               selectinload(Wishlist.product).selectinload(Product.variants))
                      .where(Wishlist.user_id == user.id, Wishlist.list_id == lst.id).order_by(Wishlist.id.desc())).all()
    return {"list": {"id": lst.id, "name": lst.name, "is_default": lst.is_default}, "items": [_ser_wish(w) for w in rows]}


@router.get("/wishlist/ids")
def wishlist_ids(user: User = Depends(current_user), db: Session = Depends(get_db)):
    ids = list(dict.fromkeys(pid for (pid,) in db.execute(select(Wishlist.product_id).where(Wishlist.user_id == user.id))))
    return {"product_ids": ids}


class WishIn(BaseModel):
    product_id: int
    list_id: int | None = None


@router.post("/wishlist", status_code=201)
def wishlist_add(body: WishIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    if not db.get(Product, body.product_id):
        raise validation_error(product_id="المنتج غير موجود.")
    lst = _own_list(db, user, body.list_id) if body.list_id else default_list(db, user)
    row = db.scalar(select(Wishlist).where(Wishlist.list_id == lst.id, Wishlist.product_id == body.product_id))
    if not row:
        row = Wishlist(user_id=user.id, list_id=lst.id, product_id=body.product_id)
        db.add(row)
        db.commit()
    return {"ok": True, "id": row.id, "list_id": lst.id}


@router.delete("/wishlist/{product_id}")
def wishlist_remove(product_id: int, list_id: int | None = None, user: User = Depends(current_user), db: Session = Depends(get_db)):
    q = db.query(Wishlist).filter(Wishlist.user_id == user.id, Wishlist.product_id == product_id)
    if list_id:
        q = q.filter(Wishlist.list_id == list_id)
    q.delete()
    db.commit()
    return {"ok": True}


class MoveIn(BaseModel):
    product_id: int
    from_list_id: int
    to_list_id: int


@router.post("/wishlist/move")
def wishlist_move(body: MoveIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    src, dst = _own_list(db, user, body.from_list_id), _own_list(db, user, body.to_list_id)
    db.query(Wishlist).filter(Wishlist.user_id == user.id, Wishlist.list_id == src.id, Wishlist.product_id == body.product_id).delete()
    row = db.scalar(select(Wishlist).where(Wishlist.list_id == dst.id, Wishlist.product_id == body.product_id))
    if not row:
        row = Wishlist(user_id=user.id, list_id=dst.id, product_id=body.product_id)
        db.add(row)
    db.commit()
    return {"ok": True, "id": row.id, "list_id": dst.id}


# ───────────────────────────── store follows ─────────────────────────────
def _ser_store(v: Vendor | None, following: bool) -> dict | None:
    if not v:
        return None
    return {"id": v.id, "store_name": v.store_name, "slug": v.slug, "logo": media_url(v.logo), "banner": media_url(v.banner),
            "description": v.description, "following": following, "url": f"/stores/{v.id}"}


@router.get("/store-follows")
def store_follows(user: User = Depends(current_user), db: Session = Depends(get_db)):
    rows = db.scalars(select(StoreFollow).options(selectinload(StoreFollow.vendor)).where(StoreFollow.user_id == user.id)
                      .order_by(StoreFollow.id.desc())).all()
    return {"stores": [s for s in (_ser_store(r.vendor, True) for r in rows) if s]}


@router.get("/store-follows/feed")
def store_feed(user: User = Depends(current_user), db: Session = Depends(get_db)):
    ids = [v for (v,) in db.execute(select(StoreFollow.vendor_id).where(StoreFollow.user_id == user.id))]
    if not ids:
        return {"updates": []}
    since = utcnow() - timedelta(days=14)
    rows = db.execute(select(Product.vendor_id, func.count(Product.id), func.max(Product.created_at))
                      .where(Product.vendor_id.in_(ids), Product.is_active.is_(True), Product.created_at >= since)
                      .group_by(Product.vendor_id).order_by(func.max(Product.created_at).desc())).all()
    vendors = {v.id: v for v in db.scalars(select(Vendor).where(Vendor.id.in_([r[0] for r in rows])))}
    return {"updates": [{"vendor_id": vid, "store_name": vendors[vid].store_name, "new_count": cnt,
                         "message": f"{vendors[vid].store_name} أضاف {cnt} منتجات جديدة.", "url": f"/stores/{vid}?tab=new",
                         "last_at": iso(last)} for vid, cnt, last in rows if vid in vendors]}


@router.get("/stores/{vendor_id}/follow-status")
def store_follow_status(vendor_id: int, user: User | None = Depends(optional_user), db: Session = Depends(get_db)):
    following = bool(user and db.scalar(select(StoreFollow.id).where(StoreFollow.user_id == user.id, StoreFollow.vendor_id == vendor_id)))
    return {"following": following, "followers_count": db.scalar(select(func.count(StoreFollow.id)).where(StoreFollow.vendor_id == vendor_id)) or 0}


@router.get("/stores/{vendor_id}")
def store_show(vendor_id: int, tab: str = "all", per_page: int = 16, page: int = 1,
               user: User | None = Depends(optional_user), db: Session = Depends(get_db)):
    v = db.get(Vendor, vendor_id)
    if not v:
        raise HTTPException(404, detail="Not found")
    cur = CurrencyService(db)
    per = min(48, max(8, per_page))
    q = select(Product).options(selectinload(Product.brand), selectinload(Product.category), selectinload(Product.vendor)).where(
        Product.vendor_id == v.id, Product.is_active.is_(True))
    if tab == "offers":
        q = q.where(Product.sale_price.is_not(None), Product.sale_price < Product.price).order_by(Product.created_at.desc())
    elif tab == "new":
        q = q.order_by(Product.created_at.desc())
    else:
        q = q.order_by(Product.is_featured.desc(), Product.created_at.desc())
    total = db.scalar(select(func.count()).select_from(q.order_by(None).subquery())) or 0
    rows = db.scalars(q.limit(per).offset((max(1, page) - 1) * per)).all()
    following = bool(user and db.scalar(select(StoreFollow.id).where(StoreFollow.user_id == user.id, StoreFollow.vendor_id == v.id)))
    new7 = db.scalar(select(func.count(Product.id)).where(Product.vendor_id == v.id, Product.is_active.is_(True),
                                                          Product.created_at >= utcnow() - timedelta(days=7))) or 0
    return {"store": _ser_store(v, following), "tab": tab, "new_last_7_days": new7,
            "products": {"data": [ser_product(db, p, cur) for p in rows],
                         "meta": {"current_page": page, "last_page": max(1, -(-total // per)), "total": total}}}


@router.post("/stores/{vendor_id}/follow")
def store_follow(vendor_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    if not db.get(Vendor, vendor_id):
        raise HTTPException(404, detail="Not found")
    if not db.scalar(select(StoreFollow.id).where(StoreFollow.user_id == user.id, StoreFollow.vendor_id == vendor_id)):
        db.add(StoreFollow(user_id=user.id, vendor_id=vendor_id))
        db.commit()
    return {"ok": True, "following": True}


@router.delete("/stores/{vendor_id}/follow")
def store_unfollow(vendor_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    db.query(StoreFollow).filter(StoreFollow.user_id == user.id, StoreFollow.vendor_id == vendor_id).delete()
    db.commit()
    return {"ok": True, "following": False}


# ───────────────────────────── product Q&A ─────────────────────────────
@router.get("/products/{product_id}/questions")
def product_questions(product_id: int, db: Session = Depends(get_db)):
    rows = db.scalars(select(ProductQuestion).where(ProductQuestion.product_id == product_id, ProductQuestion.is_public.is_(True),
                                                    ProductQuestion.answer.is_not(None)).order_by(ProductQuestion.id.desc()).limit(50)).all()
    return {"questions": [{"id": q.id, "question": q.question, "answer": q.answer, "answered_at": iso(q.answered_at),
                           "created_at": iso(q.created_at)} for q in rows]}


class QuestionIn(BaseModel):
    question: str = Field(min_length=5, max_length=1000)


@router.post("/products/{product_id}/questions", status_code=201)
def ask_question(product_id: int, body: QuestionIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    if not db.get(Product, product_id):
        raise HTTPException(404, detail="Not found")
    row = ProductQuestion(product_id=product_id, user_id=user.id, question=body.question, is_public=True)
    db.add(row)
    db.commit()
    return {"ok": True, "message": "تم إرسال سؤالك. سيظهر بعد رد المتجر.", "id": row.id}


# ───────────────────────────── reviews ─────────────────────────────
@router.get("/products/{product_id}/reviews")
def product_reviews(product_id: int, sort: str = "newest", page: int = 1, user: User | None = Depends(optional_user),
                    db: Session = Depends(get_db)):
    p = db.get(Product, product_id)
    if not p:
        raise HTTPException(404, detail="Not found")
    q = select(ProductReview).options(selectinload(ProductReview.user)).where(ProductReview.product_id == p.id, ProductReview.status == "approved")
    q = q.order_by(ProductReview.rating.desc(), ProductReview.created_at.desc()) if sort == "highest" else q.order_by(ProductReview.created_at.desc())
    total = db.scalar(select(func.count()).select_from(q.order_by(None).subquery())) or 0
    rows = db.scalars(q.limit(12).offset((page - 1) * 12)).all()
    can_review, item_id = False, None
    if user:
        item = db.scalar(select(OrderItem).join(Order, Order.id == OrderItem.order_id).where(
            OrderItem.product_id == p.id, Order.user_id == user.id, Order.status == "delivered",
            ~OrderItem.id.in_(select(ProductReview.order_item_id))).order_by(OrderItem.id.desc()))
        if item:
            can_review, item_id = True, item.id
    return {"summary": {"average": float(p.rating or 0), "count": int(p.total_reviews or 0), "label": "تقييم الوصلة"},
            "rewards": StoreSettings(db).review_rewards(), "can_review": can_review, "reviewable_order_item_id": item_id,
            "reviews": {"data": [ser_review(r) for r in rows], "current_page": page, "last_page": max(1, -(-total // 12)), "total": total}}


@router.get("/orders/{order_id}/reviewable-items")
def reviewable_items(order_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    o = db.get(Order, order_id)
    if not o or o.user_id != user.id:
        raise validation_error(order="طلب غير موجود.")
    st = StoreSettings(db)
    items = []
    if o.status == "delivered":
        reviewed = {i for (i,) in db.execute(select(ProductReview.order_item_id).where(ProductReview.order_id == o.id))}
        items = [i for i in o.items if i.product_id and i.id not in reviewed]
    r = st.review_rewards()
    return {"order_id": o.id, "status": o.status, "delivered": o.status == "delivered",
            "rewards": {**r, "estimated_syp": r["text_syp"], "fit_options": ProductReview.FIT_LABELS},
            "items": [{"order_item_id": i.id, "product_id": i.product_id, "product_name": display_name(i),
                       "image": media_url(i.product.image) if i.product else None, "product_url": f"/product/{i.product_id}"} for i in items]}


@router.post("/reviews", status_code=201)
async def store_review(order_item_id: int = Form(...), rating: int = Form(...), body: str | None = Form(default=None),
                       fit_feedback: str | None = Form(default=None), image: UploadFile | None = File(default=None),
                       images: list[UploadFile] = File(default=[]), video: UploadFile | None = File(default=None),
                       user: User = Depends(current_user), db: Session = Depends(get_db)):
    item = db.get(OrderItem, order_item_id)
    if not item:
        raise validation_error(order_item_id="البند غير موجود.")
    paths: list[str] = []
    for f in ([image] if image and image.filename else []) + [i for i in images if i.filename][:5]:
        paths.append(await save_upload(f, "reviews"))
    vpath = await save_upload(video, "reviews/videos", kinds=ALLOWED_VIDEO, max_mb=20) if video and video.filename else None
    review = create_review(db, user, item, int(rating), body, fit_feedback, paths, vpath)
    db.refresh(user)
    return {"ok": True,
            "message": f"شكراً لتقييمك! أُضيف {review.reward_syp:,} ل.س لرصيدك." if review.reward_syp > 0 else "شكراً لتقييمك!",
            "review": ser_review(review), "reward_syp": review.reward_syp, "store_credit_syp": int(user.store_credit_syp)}


# ───────────────────────────── returns & exchanges ─────────────────────────────
def _own_order_or_403(db: Session, user: User, order_id: int) -> Order:
    o = db.get(Order, order_id)
    if not o:
        raise HTTPException(404, detail="Not found")
    if o.user_id != user.id:
        raise HTTPException(403, detail="This action is unauthorized.")
    return o


@router.get("/orders/{order_id}/return-exchange-items")
def return_items(order_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    o = _own_order_or_403(db, user, order_id)
    pol = ReturnExchangePolicy(db)
    return {"order_id": o.id, "delivered": o.status == "delivered", "defaults": pol.defaults(),
            "items": pol.eligible_items_for_order(o, user)}


def _requests_for(db: Session, user: User, order_id: int | None = None):
    q = select(ReturnExchangeRequest).options(selectinload(ReturnExchangeRequest.product), selectinload(ReturnExchangeRequest.order_item)) \
        .where(ReturnExchangeRequest.user_id == user.id).order_by(ReturnExchangeRequest.id.desc())
    if order_id:
        q = q.where(ReturnExchangeRequest.order_id == order_id)
    return db.scalars(q.limit(50)).all()


@router.get("/orders/{order_id}/return-exchange-requests")
def return_requests_for_order(order_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    _own_order_or_403(db, user, order_id)
    pol = ReturnExchangePolicy(db)
    return {"data": [pol.serialize(r) for r in _requests_for(db, user, order_id)]}


@router.get("/return-exchange-requests")
def return_requests_mine(user: User = Depends(current_user), db: Session = Depends(get_db)):
    pol = ReturnExchangePolicy(db)
    return {"data": [pol.serialize(r) for r in _requests_for(db, user)]}


@router.get("/return-exchange-requests/{rid}")
def return_request_show(rid: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    r = db.get(ReturnExchangeRequest, rid)
    if not r:
        raise HTTPException(404, detail="Not found")
    if r.user_id != user.id:
        raise HTTPException(403, detail="This action is unauthorized.")
    return {"request": ReturnExchangePolicy(db).serialize(r)}


@router.post("/return-exchange-requests", status_code=201)
async def return_request_create(
    order_item_id: int = Form(...), type: str = Form(...), quantity: int | None = Form(default=None),
    reason: str | None = Form(default=None), notes: str | None = Form(default=None), pickup_at: str | None = Form(default=None),
    pickup_address: str | None = Form(default=None), exchange_variant_id: int | None = Form(default=None),
    exchange_size_label: str | None = Form(default=None), refund_method: str | None = Form(default=None),
    images: list[UploadFile] = File(default=[]), user: User = Depends(current_user), db: Session = Depends(get_db),
):
    if type not in ("return", "exchange"):
        raise validation_error(type="النوع غير صالح.")
    if refund_method and refund_method not in ("store_credit", "original", "bank"):
        raise validation_error(refund_method="طريقة الاسترداد غير صالحة.")
    item = db.get(OrderItem, order_item_id)
    if not item:
        raise validation_error(order_item_id="البند غير موجود.")
    pick = None
    if pickup_at:
        try:
            pick = datetime.fromisoformat(pickup_at.replace("Z", "+00:00")).replace(tzinfo=None)
        except ValueError:
            raise validation_error(pickup_at="تاريخ الاستلام غير صالح.")
        if pick <= utcnow():
            raise validation_error(pickup_at="يجب أن يكون موعد الاستلام في المستقبل.")
    paths = [await save_upload(f, "returns") for f in [i for i in images if i.filename][:5]]
    pol = ReturnExchangePolicy(db)
    row = pol.create_request(user, item, type, {
        "quantity": quantity, "reason": reason, "notes": notes, "pickup_at": pick, "pickup_address": pickup_address,
        "exchange_variant_id": exchange_variant_id, "exchange_size_label": exchange_size_label,
        "refund_method": refund_method or "store_credit", "images": paths})
    from ..services.notifier import Notifier
    Notifier(db).push_admin("return_request", f"طلب {row.type == 'return' and 'إرجاع' or 'استبدال'} جديد #{row.id}",
                            f"{user.name} · {display_name(item)}", None, f"/admin/returns/{row.id}", {"request_id": row.id})
    return {"ok": True, "message": f"تم إرسال طلب {'استبدال' if type == 'exchange' else 'إرجاع'} — بانتظار مراجعة وصلة.",
            "request": pol.serialize(row)}


# ───────────────────────────── notifications & devices ─────────────────────────────
@router.get("/notifications")
def notifications(user: User = Depends(current_user), db: Session = Depends(get_db)):
    rows = db.scalars(select(Notification).where(Notification.user_id == user.id).order_by(Notification.created_at.desc()).limit(50)).all()
    unread = db.scalar(select(func.count(Notification.id)).where(Notification.user_id == user.id, Notification.read_at.is_(None))) or 0
    return {"unread_count": unread, "notifications": [{
        "id": n.id, "type": n.data.get("type") or n.type, "title": n.data.get("title") or "إشعار", "body": n.data.get("body"),
        "action_url": n.data.get("action_url"), "order_id": n.data.get("order_id"), "status": n.data.get("status"),
        "status_label": n.data.get("status_label"), "read_at": iso(n.read_at), "created_at": iso(n.created_at)} for n in rows]}


@router.post("/notifications/read-all")
def notifications_read_all(user: User = Depends(current_user), db: Session = Depends(get_db)):
    db.query(Notification).filter(Notification.user_id == user.id, Notification.read_at.is_(None)).update({"read_at": utcnow()})
    db.commit()
    return {"ok": True}


@router.post("/notifications/{nid}/read")
def notification_read(nid: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    n = db.scalar(select(Notification).where(Notification.id == nid, Notification.user_id == user.id))
    if not n:
        raise HTTPException(404, detail="Not found")
    n.read_at = utcnow()
    db.commit()
    return {"ok": True}


@router.get("/push/status")
def push_status():
    ready = bool(settings.firebase_enabled and settings.firebase_project_id and settings.firebase_credentials)
    return {"fcm_ready": ready, "project_id": settings.firebase_project_id if ready else None}


class DeviceIn(BaseModel):
    token: str = Field(min_length=20, max_length=512)
    platform: str | None = Field(default=None, pattern="^(android|ios|web)$")
    device_name: str | None = Field(default=None, max_length=120)
    app: str | None = Field(default=None, pattern="^(customer|driver|admin)$")


@router.post("/device-tokens", status_code=201)
def device_register(body: DeviceIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    app = body.app or "customer"
    th = hash_value(body.token.strip())
    sight = db.scalar(select(DeviceSighting).where(DeviceSighting.token_hash == th, DeviceSighting.user_id == user.id))
    if sight:
        sight.last_seen_at, sight.device_name, sight.platform = utcnow(), body.device_name, body.platform
    else:
        db.add(DeviceSighting(token_hash=th, user_id=user.id, device_name=body.device_name, platform=body.platform, app=app,
                              first_seen_at=utcnow(), last_seen_at=utcnow()))
    db.query(DeviceToken).filter(DeviceToken.token == body.token, DeviceToken.user_id != user.id).delete()
    row = db.scalar(select(DeviceToken).where(DeviceToken.token == body.token))
    if row:
        row.user_id, row.platform, row.device_name, row.app, row.last_used_at = user.id, body.platform, body.device_name, app, utcnow()
    else:
        row = DeviceToken(user_id=user.id, token=body.token, platform=body.platform, device_name=body.device_name, app=app, last_used_at=utcnow())
        db.add(row)
    db.commit()
    return {"ok": True, "fcm_ready": bool(settings.firebase_enabled), "device_token_id": row.id}


class TokenIn(BaseModel):
    token: str = Field(max_length=512)


@router.delete("/device-tokens")
def device_unregister(body: TokenIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    db.query(DeviceToken).filter(DeviceToken.user_id == user.id, DeviceToken.token == body.token).delete()
    db.commit()
    return {"ok": True}


# ───────────────────────────── my orders ─────────────────────────────
def _filter_group(key: str, pay: str | None) -> str:
    if pay == "refunded":
        return "refunded"
    return {"delivered": "completed", "cancelled": "cancelled", "failed_delivery": "cancelled", "returned": "returned"}.get(key, "active")


def _filter_status(key: str, pay: str | None) -> str:
    if pay == "refunded":
        return "refunded"
    return {"pending": "pending", "preparing": "processing", "shipped": "shipped", "out_for_delivery": "shipped", "delivered": "delivered",
            "cancelled": "cancelled", "failed_delivery": "cancelled", "returned": "returned"}.get(key, key)


@router.get("/my-orders")
def my_orders(scope: str = "active", user: User = Depends(current_user), db: Session = Depends(get_db)):
    d = dl.DeliveryService(db)
    orders = db.scalars(select(Order).options(
        selectinload(Order.items).selectinload(OrderItem.product), selectinload(Order.items).selectinload(OrderItem.platform),
        selectinload(Order.payment), selectinload(Order.driver), selectinload(Order.delivery_events), selectinload(Order.shipping_address))
        .where(Order.user_id == user.id).order_by(Order.id.desc())).all()
    rows = []
    for o in orders:
        key = dl.customer_status_key(o.status)
        ps = o.payment.status if o.payment else None
        grp, fstatus = _filter_group(key, ps), _filter_status(key, ps)
        minutes = d.minutes_remaining(o)
        created = o.placed_at or o.created_at
        rows.append({
            "key": f"order-{o.id}", "type": "order", "channel_label": "تسوق وصلة", "id": o.id, "source": sources_label(o),
            "source_key": o.source_type or "local", "status": o.status, "status_label": dl.customer_status_label(o.status),
            "status_key": key, "filter_group": grp, "filter_status": fstatus, "is_active": grp == "active",
            "progress_percent": d.progress_percent(o), "minutes_remaining": minutes,
            "eta_hint": f"تقريباً {minutes} دقيقة" if minutes and minutes > 0 else ("تم التوصيل" if key == "delivered" else None),
            "tracking_number": o.tracking_number, "total": float(o.total), "payment_status": ps,
            "items": [{"name": display_name(i), "quantity": i.quantity, "source": source_label(i),
                       "image": media_url(i.product.image) if i.product and i.product.image else (i.meta or {}).get("image")} for i in o.items],
            "can_track": True, "track_url": f"/orders/{o.id}/track", "details_url": f"/orders/{o.id}/track",
            "invoice_url": f"/orders/{o.id}/invoice", "can_invoice": grp != "active" or key == "delivered",
            "can_reorder": any(bool(i.product_id) for i in o.items), "can_cancel": dl.can_customer_cancel(o),
            "cancel_policy": dl.customer_cancel_policy(o), "estimated_delivery": d.estimated_delivery(o),
            "created_at": iso(created), "date_label": created.strftime("%Y/%m/%d") if created else None,
            "sort_at": int(created.timestamp()) if created else o.id,
        })
    labels = {"local_errand": "على بابك · مشوار", "parcel_receive": "على بابك · استلام", "parcel_send": "على بابك · إرسال"}
    st_labels = {"pending": "بانتظار التأكيد", "accepted": "تم التأكيد", "shopping": "قيد التنفيذ", "delivered": "تم", "cancelled": "ملغى"}
    progress = {"pending": 15, "accepted": 40, "shopping": 70, "delivered": 100}
    for e in db.scalars(select(ExpressErrandRequest).where(ExpressErrandRequest.user_id == user.id).order_by(ExpressErrandRequest.id.desc())):
        active = e.status in ("pending", "accepted", "shopping")
        preview = " · ".join(i.get("name", "") for i in (e.items or [])[:3])
        if e.parcel_description:
            preview = e.parcel_description
        rows.append({
            "key": f"errand-{e.id}", "type": "errand", "channel_label": labels.get(e.service_type, "على بابك"), "id": e.id,
            "reference": e.reference, "source": labels.get(e.service_type, "على بابك"), "status": e.status,
            "status_label": st_labels.get(e.status, e.status), "status_key": e.status, "filter_group": "active" if active else "completed",
            "filter_status": "processing" if active else "delivered", "is_active": active, "progress_percent": progress.get(e.status, 0),
            "minutes_remaining": 45 if active else None,
            "eta_hint": f"خدمة: {int(e.quote_total_syp):,} ل.س" if e.quote_total_syp else ("بانتظار التنفيذ" if active else None),
            "tracking_number": e.reference, "total": float(e.quote_total_syp) if e.quote_total_syp else None,
            "items": [{"name": preview, "quantity": 1, "image": None}] if preview else [], "can_track": False,
            "track_url": "/express/errand", "details_url": "/express/errand", "invoice_url": None, "can_invoice": False,
            "can_reorder": False, "can_cancel": False, "origin_governorate": e.origin_governorate,
            "destination_governorate": e.destination_governorate, "created_at": iso(e.created_at),
            "date_label": e.created_at.strftime("%Y/%m/%d") if e.created_at else None,
            "sort_at": int(e.created_at.timestamp()) if e.created_at else e.id,
        })
    from .express import ORDER_LABELS, ORDER_PROGRESS
    for x in db.scalars(select(ExpressOrder).options(selectinload(ExpressOrder.items), selectinload(ExpressOrder.store))
                        .where(ExpressOrder.user_id == user.id).order_by(ExpressOrder.id.desc())):
        active = x.status in ("pending", "preparing", "out_for_delivery")
        rows.append({
            "key": f"express-{x.id}", "type": "express", "channel_label": "طلباتي · طعام", "id": x.id, "reference": x.reference,
            "source": x.store.store_name if x.store else "طلباتي", "status": x.status, "status_label": ORDER_LABELS.get(x.status, x.status),
            "status_key": x.status, "filter_group": "active" if active else ("cancelled" if x.status == "cancelled" else "completed"),
            "filter_status": "processing" if active else x.status, "is_active": active, "progress_percent": ORDER_PROGRESS.get(x.status, 0),
            "minutes_remaining": 35 if active else None, "eta_hint": "التوصيل خلال 25–40 دقيقة" if active else None,
            "tracking_number": x.reference, "total": float(x.total_syp),
            "items": [{"name": i.name, "quantity": i.quantity, "image": i.image} for i in x.items],
            "can_track": True, "track_url": f"/express/orders/{x.id}", "details_url": f"/express/orders/{x.id}", "invoice_url": None,
            "can_invoice": False, "can_reorder": False, "can_cancel": x.status == "pending", "created_at": iso(x.created_at),
            "date_label": x.created_at.strftime("%Y/%m/%d") if x.created_at else None,
            "sort_at": int(x.created_at.timestamp()) if x.created_at else x.id,
        })
    rows.sort(key=lambda r: r["sort_at"], reverse=True)
    counts = {"active": sum(1 for r in rows if r["is_active"]), "history": sum(1 for r in rows if not r["is_active"])}
    if scope == "active":
        rows = [r for r in rows if r["is_active"]]
    elif scope == "history":
        rows = [r for r in rows if not r["is_active"]]
    return {"data": rows, "counts": counts}
