"""Coupons, store credit and product reviews."""
from __future__ import annotations

from datetime import datetime

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..models import (
    Coupon, Order, OrderItem, Product, ProductReview, StoreCreditTransaction, User, utcnow,
)
from ..utils import iso, media_url, validation_error
from .settings_store import StoreSettings


# ───────────────────────────── coupons ─────────────────────────────
def coupon_valid(c: Coupon) -> bool:
    if not c.is_active:
        return False
    now = utcnow()
    if c.starts_at and c.starts_at > now:
        return False
    if c.ends_at and c.ends_at < now:
        return False
    if c.usage_limit is not None and c.used_count >= c.usage_limit:
        return False
    return True


def coupon_discount(c: Coupon, subtotal: float) -> float:
    if c.min_subtotal is not None and subtotal < float(c.min_subtotal):
        return 0.0
    d = float(c.value) if c.type == "fixed" else round(subtotal * float(c.value) / 100, 2)
    if c.max_discount is not None:
        d = min(d, float(c.max_discount))
    return max(0.0, min(d, subtotal))


def find_coupon(db: Session, code: str) -> Coupon | None:
    return db.scalar(select(Coupon).where(func.upper(Coupon.code) == code.strip().upper()))


def preview_coupon(db: Session, code: str, subtotal: float) -> dict:
    c = find_coupon(db, code)
    if not c or not coupon_valid(c):
        raise validation_error(coupon="كود الخصم غير صالح أو منتهٍ.")
    disc = coupon_discount(c, subtotal)
    if disc <= 0:
        raise validation_error(coupon=(f"الحد الأدنى للطلب {float(c.min_subtotal):,.0f} لتطبيق الكوبون."
                                       if c.min_subtotal else "لا يمكن تطبيق هذا الكوبون على سلتك."))
    return {"ok": True, "valid": True, "code": c.code, "name": c.name, "type": c.type, "value": float(c.value),
            "discount": disc, "subtotal_after": max(0.0, subtotal - disc)}


# ───────────────────────────── store credit ─────────────────────────────
def debit_credit(db: Session, user: User, amount: int, type_: str, related: object | None = None, notes: str | None = None) -> None:
    if user.store_credit_syp < amount:
        raise validation_error(method="رصيد غير كافٍ.")
    user.store_credit_syp -= amount
    db.add(StoreCreditTransaction(
        user_id=user.id, amount_syp=-amount, type=type_,
        related_type=type(related).__name__ if related is not None else None,
        related_id=getattr(related, "id", None), notes=notes))


def credit_credit(db: Session, user: User, amount: int, type_: str, related: object | None = None,
                  notes: str | None = None, created_by: int | None = None) -> None:
    if amount < 1:
        raise ValueError("مبلغ الرصيد غير صالح.")
    user.store_credit_syp += amount
    db.add(StoreCreditTransaction(
        user_id=user.id, amount_syp=amount, type=type_,
        related_type=type(related).__name__ if related is not None else None,
        related_id=getattr(related, "id", None), notes=notes, created_by=created_by))


# ───────────────────────────── reviews ─────────────────────────────
def mask_email(email: str) -> str:
    local, _, domain = email.partition("@")
    domain = domain or "mail.com"
    visible = local[: min(5, max(1, len(local)))]
    return f"{visible}******@{domain}"


def masked_identity(u: User | None) -> str:
    if u and u.email and "@" in u.email:
        return mask_email(u.email)
    name = (u.name if u else "") or "عميل"
    return name[:2] + "*" * max(4, len(name) - 2)


def avatar_letter(u: User | None) -> str:
    src = (u.email or u.name) if u else "و"
    return (src[:1] or "و").upper()


def ser_review(r: ProductReview) -> dict:
    paths = r.image_paths or ([r.image_path] if r.image_path else [])
    urls = [media_url(p) for p in paths]
    return {
        "id": r.id, "rating": r.rating, "body": r.body, "fit_feedback": r.fit_feedback,
        "fit_label": ProductReview.FIT_LABELS.get(r.fit_feedback or ""), "image_url": urls[0] if urls else None,
        "image_urls": urls, "video_url": media_url(r.video_path), "masked_identity": masked_identity(r.user),
        "avatar_letter": avatar_letter(r.user), "created_at": iso(r.created_at), "reward_syp": r.reward_syp,
    }


def recalculate_rating(db: Session, product: Product) -> None:
    total, avg = db.execute(
        select(func.count(ProductReview.id), func.avg(ProductReview.rating)).where(
            ProductReview.product_id == product.id, ProductReview.status == "approved")
    ).one()
    product.total_reviews = int(total or 0)
    product.rating = round(float(avg), 1) if total else 0
    db.commit()


def create_review(db: Session, user: User, item: OrderItem, rating: int, body: str | None, fit: str | None,
                  image_paths: list[str], video_path: str | None) -> ProductReview:
    order = item.order
    if not order or int(order.user_id) != int(user.id):
        raise validation_error(order_item_id="هذا البند ليس لطلبك.")
    if order.status != "delivered":
        raise validation_error(order_item_id="يمكن التقييم بعد استلام الطلبية فقط.")
    if not item.product_id or not item.product:
        raise validation_error(order_item_id="التقييم متاح لمنتجات وصلة المحلية فقط.")
    if db.scalar(select(ProductReview.id).where(ProductReview.order_item_id == item.id)):
        raise validation_error(order_item_id="قيّمتِ هذا المنتج مسبقاً لهذا الطلب.")
    body = (body or "").strip() or None
    if fit and fit not in ProductReview.FIT_LABELS:
        raise validation_error(fit_feedback="خيار القياس غير صالح.")
    has_media = bool(image_paths or video_path)
    if not body and not has_media:
        raise validation_error(body="اكتبي تعليقاً أو ارفعي صورة/فيديو (واحد على الأقل).")
    if not 1 <= rating <= 5:
        raise validation_error(rating="التقييم يجب أن يكون بين 1 و 5.")
    reward = StoreSettings(db).review_reward_for(has_media)
    review = ProductReview(
        user_id=user.id, product_id=item.product_id, order_id=order.id, order_item_id=item.id, rating=rating,
        body=body, fit_feedback=fit, image_path=image_paths[0] if image_paths else None,
        image_paths=image_paths or None, video_path=video_path, reward_syp=reward, status="approved")
    db.add(review)
    db.flush()
    if reward > 0:
        credit_credit(db, user, reward, StoreCreditTransaction.TYPE_REVIEW_REWARD, review, f"مكافأة تقييم منتج #{item.product_id}")
    db.commit()
    recalculate_rating(db, item.product)
    return review
