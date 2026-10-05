"""ReturnExchangePolicy — eligibility windows (from delivery date), requests, tracking + refund timelines."""
from __future__ import annotations

from datetime import datetime, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import (
    Order, OrderItem, Product, ProductVariant, ReturnExchangeRequest, User, utcnow,
)
from ..utils import iso, media_url, validation_error
from .settings_store import StoreSettings

REASONS = {
    "wrong_size": "مقاس خاطئ",
    "wrong_item": "صنف مختلف",
    "damaged": "تالف / معيب",
    "not_as_described": "غير مطابق للوصف",
    "changed_mind": "غيّرت رأيي",
    "other": "سبب آخر",
}
TYPE_LABELS = {"return": "إرجاع", "exchange": "استبدال"}
STATUS_LABELS = {"approved": "مقبول", "rejected": "مرفوض", "completed": "مكتمل", "pending": "قيد المراجعة"}
TRACK_LABELS = {
    "pickup_scheduled": "موعد الاستلام محدد", "in_transit": "في الطريق للمستودع", "received": "وصل للمستودع",
    "approved": "مقبول", "completed": "مكتمل", "rejected": "مرفوض", "requested": "تم تقديم الطلب",
}
REFUND_METHOD_LABELS = {"store_credit": "رصيد المحفظة", "original": "نفس طريقة الدفع", "bank": "تحويل بنكي"}


def refund_method_label(method: str | None) -> str:
    return REFUND_METHOD_LABELS.get(method or "", method or "رصيد المحفظة")


def track_timeline(r: ReturnExchangeRequest) -> list[dict]:
    steps = {
        "requested": "تم تقديم الطلب", "pickup_scheduled": "جدولة الاستلام", "in_transit": "في الطريق",
        "received": "وصل للمستودع", "approved": "تمت الموافقة", "completed": "مكتمل",
    }
    if r.track_status == "rejected" or r.status == "rejected":
        steps = {"requested": "تم تقديم الطلب", "rejected": "مرفوض"}
    order = list(steps)
    current = r.track_status or "requested"
    idx = order.index(current) if current in order else 0
    out = []
    for i, key in enumerate(order):
        out.append({
            "key": key, "label": steps[key],
            "done": i < idx or current == "completed",
            "current": (key == "completed") if current == "completed" else i == idx,
        })
    return out


def refund_timeline(r: ReturnExchangeRequest) -> dict | None:
    if r.type != "return" or not r.refund_status:
        return None
    steps = {"requested": "طلب استرداد", "approved": "موافق عليه", "processing": "قيد المعالجة", "refunded": "تم الاسترداد"}
    order = list(steps)
    current = r.refund_status
    idx = order.index(current) if current in order else 0
    dates = {"requested": r.refund_requested_at, "approved": r.refund_approved_at,
             "processing": r.refund_processing_at, "refunded": r.refunded_at}
    return {
        "amount": float(r.refund_amount or 0),
        "method": r.refund_method,
        "method_label": refund_method_label(r.refund_method),
        "status": r.refund_status,
        "date": iso(dates.get(current) or r.refund_requested_at),
        "steps": [{
            "key": k, "label": steps[k],
            "done": i < idx or current == "refunded",
            "current": (k == "refunded") if current == "refunded" else i == idx,
            "at": iso(dates.get(k)),
        } for i, k in enumerate(order)],
    }


class ReturnExchangePolicy:
    def __init__(self, db: Session):
        self.db = db
        self.settings = StoreSettings(db)

    def defaults(self) -> dict:
        return {
            "return_days": self.settings.return_days_default(),
            "exchange_days": self.settings.exchange_days_default(),
            "from": "delivery",
            "reasons": REASONS,
        }

    def product_policy(self, product: Product | None) -> dict:
        d = self.defaults()
        if not product:
            return {"allow_return": False, "allow_exchange": False, "return_days": d["return_days"],
                    "exchange_days": d["exchange_days"], "label": "غير قابل للإرجاع أو الاستبدال عبر التطبيق"}
        rd = int(product.return_days) if product.return_days is not None else d["return_days"]
        ed = int(product.exchange_days) if product.exchange_days is not None else d["exchange_days"]
        ar = bool(product.allow_return if product.allow_return is not None else True)
        ae = bool(product.allow_exchange if product.allow_exchange is not None else True)
        parts = [f"إرجاع خلال {rd} أيام من الاستلام" if ar else "غير قابل للإرجاع",
                 f"استبدال خلال {ed} أيام من الاستلام" if ae else "غير قابل للاستبدال"]
        return {"allow_return": ar, "allow_exchange": ae, "return_days": rd, "exchange_days": ed, "label": " · ".join(parts)}

    @staticmethod
    def size_label_from_variant(v: ProductVariant) -> str:
        m = v.meta or {}
        if m.get("size") or m.get("size_name"):
            color = m.get("color_name")
            size = m.get("size_name") or m.get("size")
            return f"{color} · {size}" if color else str(size)
        return ((v.option_name + ": ") if v.option_name else "") + (v.option_value or "")

    def size_label_from_item(self, item: OrderItem) -> str | None:
        if item.variant:
            return self.size_label_from_variant(item.variant)
        m = item.meta or {}
        return m.get("size_name") or m.get("size") or (m.get("variant_data") or {}).get("size_name")

    def eligibility(self, item: OrderItem, type_: str) -> dict:
        order = item.order
        product = item.product
        policy = self.product_policy(product)
        days = policy["exchange_days"] if type_ == "exchange" else policy["return_days"]
        allowed = policy["allow_exchange"] if type_ == "exchange" else policy["allow_return"]
        delivered_at = order.delivered_at if order else None
        deadline = delivered_at + timedelta(days=days) if delivered_at else None
        reasons: list[str] = []
        if not order or int(order.user_id) < 1:
            reasons.append("طلب غير صالح")
        if order and order.status != "delivered":
            reasons.append("يبدأ الإرجاع/الاستبدال بعد استلام الطلبية فقط")
        if not item.product_id or not product:
            reasons.append("المنتجات الخارجية غير قابلة للإرجاع/الاستبدال من التطبيق حالياً")
        if not allowed:
            reasons.append("هذا المنتج غير قابل للاستبدال" if type_ == "exchange" else "هذا المنتج غير قابل للإرجاع")
        if order and order.status == "delivered" and not delivered_at:
            reasons.append("تاريخ الاستلام غير مسجّل")
        if deadline and utcnow() > deadline:
            reasons.append(f"انتهت المدة المسموحة ({days} أيام من الاستلام)")
        exists = self.db.scalar(
            select(ReturnExchangeRequest.id).where(
                ReturnExchangeRequest.order_item_id == item.id, ReturnExchangeRequest.type == type_,
                ReturnExchangeRequest.status.in_(["pending", "approved", "completed"]),
            ).limit(1)
        )
        if exists:
            reasons.append(f"يوجد طلب {type_} مسبقاً لهذا الصنف")
        return {
            "eligible": not reasons, "type": type_, "days": days, "deadline_at": iso(deadline),
            "delivered_at": iso(delivered_at), "reasons": reasons, "policy": policy, "defaults": self.defaults(),
            "max_quantity": max(1, int(item.quantity)), "from_size_label": self.size_label_from_item(item),
        }

    def create_request(self, user: User, item: OrderItem, type_: str, payload: dict) -> ReturnExchangeRequest:
        if int(item.order.user_id) != int(user.id):
            raise validation_error(order_item_id="هذا البند ليس لطلبك.")
        check = self.eligibility(item, type_)
        if not check["eligible"]:
            raise validation_error(order_item_id=check["reasons"][0] if check["reasons"] else "غير مسموح")
        qty = max(1, min(int(payload.get("quantity") or item.quantity), int(item.quantity)))
        ex_variant_id = payload.get("exchange_variant_id")
        ex_size = payload.get("exchange_size_label")
        if type_ == "exchange":
            if ex_variant_id:
                variant = self.db.scalar(select(ProductVariant).where(
                    ProductVariant.id == ex_variant_id, ProductVariant.product_id == item.product_id))
                if not variant:
                    raise validation_error(exchange_variant_id="المقاس المطلوب غير صالح.")
                if int(variant.stock_qty) <= 0:
                    raise validation_error(exchange_variant_id="المقاس المطلوب غير متوفر.")
                ex_size = self.size_label_from_variant(variant)
            elif not ex_size:
                raise validation_error(exchange_size_label="اختاري المقاس الجديد للاستبدال.")
        pickup_at = payload.get("pickup_at")
        track = "pickup_scheduled" if pickup_at else "requested"
        unit = float(item.unit_price or 0)
        is_return = type_ == "return"
        row = ReturnExchangeRequest(
            user_id=user.id, order_id=item.order_id, order_item_id=item.id, product_id=item.product_id,
            type=type_, quantity=qty, status="pending", track_status=track,
            reason=payload.get("reason"), notes=payload.get("notes"), images=payload.get("images") or None,
            pickup_at=pickup_at, pickup_address=payload.get("pickup_address"),
            exchange_variant_id=ex_variant_id, exchange_size_label=ex_size,
            from_size_label=check["from_size_label"],
            deadline_at=datetime.fromisoformat(check["deadline_at"].rstrip("Z")) if check["deadline_at"] else None,
            refund_status="requested" if is_return else None,
            refund_amount=round(unit * qty, 2) if is_return else None,
            refund_method=(payload.get("refund_method") or "store_credit") if is_return else None,
            refund_requested_at=utcnow() if is_return else None,
        )
        self.db.add(row)
        self.db.commit()
        return row

    def eligible_items_for_order(self, order: Order, user: User) -> list[dict]:
        if int(order.user_id) != int(user.id) or order.status != "delivered":
            return []
        out = []
        for item in order.items:
            ret = self.eligibility(item, "return")
            exc = self.eligibility(item, "exchange")
            if not ret["eligible"] and not exc["eligible"]:
                continue
            sizes = []
            if item.product:
                for v in item.product.variants:
                    sizes.append({
                        "id": v.id, "label": self.size_label_from_variant(v), "stock_qty": int(v.stock_qty),
                        "available": int(v.stock_qty) > 0, "is_current": int(v.id) == int(item.product_variant_id or 0),
                    })
            out.append({
                "order_item_id": item.id, "product_id": item.product_id,
                "product_name": item.product_name or (item.product.name if item.product else "منتج"),
                "image": media_url(item.product.image) if item.product else None,
                "quantity": int(item.quantity), "unit_price": float(item.unit_price),
                "from_size_label": self.size_label_from_item(item), "exchange_sizes": sizes,
                "return": ret, "exchange": exc,
            })
        return out

    def serialize(self, r: ReturnExchangeRequest) -> dict:
        return {
            "id": r.id, "type": r.type, "type_label": TYPE_LABELS.get(r.type, r.type),
            "status": r.status, "status_label": STATUS_LABELS.get(r.status, "قيد المراجعة"),
            "track_status": r.track_status, "track_status_label": TRACK_LABELS.get(r.track_status, "تم تقديم الطلب"),
            "track_timeline": track_timeline(r), "refund": refund_timeline(r),
            "quantity": r.quantity, "reason": r.reason, "reason_label": REASONS.get(r.reason or "", r.reason),
            "notes": r.notes, "images": [media_url(p) for p in (r.images or [])],
            "pickup_at": iso(r.pickup_at), "pickup_address": r.pickup_address,
            "from_size_label": r.from_size_label, "exchange_size_label": r.exchange_size_label,
            "exchange_variant_id": r.exchange_variant_id,
            "product_name": (r.product.name if r.product else None) or (r.order_item.product_name if r.order_item else None),
            "order_id": r.order_id, "created_at": iso(r.created_at), "track_url": f"/orders/{r.order_id}/track#returns",
        }
