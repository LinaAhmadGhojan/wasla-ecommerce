"""OrderDeliveryService — status machine, logistics checklist, OTP, proof, timeline (port of the PHP service)."""
from __future__ import annotations

import random
import re
import secrets
from datetime import datetime

from fastapi import HTTPException, UploadFile
from sqlalchemy.orm import Session

from .. import config
from ..models import DeliveryEvent, Order, User, utcnow
from ..utils import iso, validation_error

STATUSES = {
    "pending": "بانتظار التأكيد",
    "confirmed": "قيد التجهيز",
    "preparing": "قيد التجهيز",
    "shipped": "تم الشحن",
    "out_for_delivery": "خرج للتسليم",
    "delivered": "مستلم",
    "failed_delivery": "تعذّر التسليم",
    "returned": "مرتجع",
    "cancelled": "ملغي",
    "assigned": "قيد التجهيز",
    "picked_up": "تم الشحن",
}
CUSTOMER_LABELS = dict(STATUSES)

LOGISTICS = {
    "local_warehouse": "مستودع محلي",
    "packing": "استلام تغليف",
    "hub": "وصل للسنتر",
    "international": "الشحن بالخارج",
    "qadmous_syria": "الشحن قدموس داخل سوريا",
    "out_with_driver": "خرج مع المندوب",
}
LOGISTICS_INTERNAL = {"driver_assigned": "إسناد مندوب"}

FAILURE_REASONS = {
    "customer_absent": "الزبون غير موجود",
    "customer_refused": "الزبون رفض الاستلام",
    "wrong_address": "عنوان خاطئ",
    "cash_issue": "مشكلة تحصيل كاش",
    "damaged": "الطرد تالف",
    "other": "سبب آخر",
}

TRANSITIONS = {
    "pending": ["preparing", "cancelled"],
    "confirmed": ["preparing", "shipped", "cancelled"],
    "preparing": ["shipped", "cancelled"],
    "assigned": ["shipped", "out_for_delivery", "cancelled"],
    "picked_up": ["shipped", "out_for_delivery", "cancelled"],
    "shipped": ["out_for_delivery", "delivered", "failed_delivery", "cancelled"],
    "out_for_delivery": ["delivered", "failed_delivery", "cancelled"],
    "failed_delivery": ["out_for_delivery", "returned", "cancelled"],
    "returned": ["cancelled"],
    "delivered": [],
    "cancelled": [],
}

NOTIFY_STATUSES = {"pending", "preparing", "confirmed", "shipped", "out_for_delivery", "delivered",
                   "failed_delivery", "cancelled", "returned"}

ADMIN_SELECTABLE = {
    "pending": "بانتظار التأكيد", "preparing": "قيد التجهيز", "shipped": "تم الشحن",
    "out_for_delivery": "خرج للتسليم", "delivered": "مستلم", "failed_delivery": "تعذّر التسليم",
    "returned": "مرتجع", "cancelled": "ملغي",
}


def status_label(status: str) -> str:
    return STATUSES.get(status, status)


def customer_status_label(status: str) -> str:
    return CUSTOMER_LABELS.get(status, status_label(status))


def customer_status_key(status: str) -> str:
    if status in ("confirmed", "assigned"):
        return "preparing"
    if status == "picked_up":
        return "shipped"
    return status


def allowed_next(status: str) -> list[str]:
    return TRANSITIONS.get(status, [])


def generate_tracking_number(order: Order) -> str:
    return "WAS" + str(order.id).zfill(6) + secrets.token_hex(2).upper()


def generate_otp() -> str:
    return str(random.SystemRandom().randint(100000, 999999))


def can_customer_cancel(order: Order) -> bool:
    return customer_status_key(order.status) in ("pending", "preparing")


def customer_cancel_policy(order: Order) -> str:
    key = customer_status_key(order.status)
    return {"pending": "always", "preparing": "maybe"}.get(key, "never")


class DeliveryService:
    def __init__(self, db: Session):
        self.db = db

    # ── records ──
    def record(self, order: Order, status: str, title: str, actor: User | None = None,
               meta: dict | None = None, note: str | None = None) -> DeliveryEvent:
        ev = DeliveryEvent(order_id=order.id, actor_id=actor.id if actor else None, status=status,
                           title=title, note=note, meta=meta or None)
        self.db.add(ev)
        self.db.flush()
        self.db.refresh(order, ["delivery_events"])
        return ev

    def ensure_initial_event(self, order: Order) -> None:
        if order.delivery_events:
            return
        self.record(order, order.status or "pending", customer_status_label(order.status or "pending"), order.user,
                    {"placed_at": iso(order.placed_at), "customer_visible": True})
        self.db.commit()

    # ── logistics ──
    def assign_driver(self, order: Order, driver: User, actor: User | None = None) -> Order:
        if order.status in ("delivered", "cancelled", "returned"):
            raise validation_error(driver_id="لا يمكن إسناد سائق لطلب منتهٍ.")
        order.driver_id = driver.id
        order.delivery_otp = order.delivery_otp or generate_otp()
        order.delivery_otp_verified_at = None
        order.delivery_otp_attempts = 0
        order.tracking_number = order.tracking_number or generate_tracking_number(order)
        order.assigned_at = utcnow()
        self.record(order, order.status, "لوجستي: إسناد مندوب", actor, {
            "logistics": "driver_assigned", "driver_id": driver.id, "driver_name": driver.name,
            "customer_visible": False,
        }, f"{LOGISTICS_INTERNAL['driver_assigned']} — {driver.name} · تتبع: {order.tracking_number}")
        self.db.commit()
        return order

    def add_logistics_note(self, order: Order, key: str, actor: User | None = None, note: str | None = None) -> Order:
        labels = {**LOGISTICS, **LOGISTICS_INTERNAL}
        if key not in labels:
            raise validation_error(logistics="مرحلة لوجستية غير معروفة.")
        if any((e.meta or {}).get("logistics") == key for e in order.delivery_events):
            return order
        visible = key in LOGISTICS
        label = labels[key]
        self.record(order, order.status, label if visible else f"لوجستي: {label}", actor,
                    {"logistics": key, "customer_visible": visible}, note or label)
        self.db.commit()
        return order

    def logistics_checklist(self, order: Order) -> list[dict]:
        done: dict[str, dict] = {}
        for e in order.delivery_events:
            key = (e.meta or {}).get("logistics")
            if key and key in LOGISTICS and key not in done:
                done[key] = {"at": iso(e.created_at), "note": e.note}
        steps, found = [], False
        for key, label in LOGISTICS.items():
            is_done = key in done
            current = not is_done and not found
            if current:
                found = True
            steps.append({"key": key, "label": label, "done": is_done, "current": current,
                          "at": done.get(key, {}).get("at"), "note": done.get(key, {}).get("note")})
        if not found:
            for s in steps:
                s["current"] = False
        return steps

    # ── customer view ──
    def customer_status_steps(self, order: Order) -> list[dict]:
        keys = ["placed", "confirmed", "preparing", "packed", "shipped", "out_for_delivery", "delivered"]
        labels = {
            "placed": "تم استلام الطلب", "confirmed": "تم التأكيد", "preparing": "قيد التجهيز",
            "packed": "تم التغليف", "shipped": "تم الشحن", "out_for_delivery": "خرج للتسليم",
            "delivered": "تم التسليم",
        }
        key = customer_status_key(order.status)
        if key in ("cancelled", "returned", "failed_delivery"):
            return [{"key": k, "label": labels[k], "done": False, "current": False} for k in keys]
        packing_done = any((e.meta or {}).get("logistics") == "packing" for e in order.delivery_events)
        idx = {"pending": 0, "preparing": 3 if packing_done else 2, "shipped": 4,
               "out_for_delivery": 5, "delivered": 6}.get(key, 0)
        if key == "preparing" and idx < 2:
            idx = 2
        if key in ("shipped", "out_for_delivery", "delivered"):
            idx = max(idx, 4)
        out = []
        for i, k in enumerate(keys):
            done = True if key == "delivered" else i < idx
            current = (k == "delivered") if key == "delivered" else i == idx
            out.append({"key": k, "label": labels[k], "done": done, "current": current})
        return out

    def progress_percent(self, order: Order) -> int:
        steps = self.customer_status_steps(order)
        total = max(len(steps), 1)
        done = sum(1 for s in steps if s["done"])
        current = next((s for s in steps if s["current"]), None)
        if customer_status_key(order.status) == "delivered":
            return 100
        if current:
            return int(min(95, round(((done + 0.45) / total) * 100)))
        return int(min(90, round((done / total) * 100)))

    def minutes_remaining(self, order: Order) -> int | None:
        return {"pending": 180, "preparing": 90, "shipped": 45, "out_for_delivery": 18, "delivered": 0}.get(
            customer_status_key(order.status))

    def live_location(self, order: Order) -> dict | None:
        geo = order.delivery_geo
        if isinstance(geo, dict) and geo.get("destination", {}).get("lat") is not None:
            destination, origin, driver = geo["destination"], geo.get("origin"), geo.get("driver")
        else:
            addr = order.shipping_address
            if not addr or addr.latitude is None or addr.longitude is None:
                return None
            destination = {"lat": float(addr.latitude), "lng": float(addr.longitude), "label": addr.city or "عنوان التوصيل"}
            origin, driver = dict(config.WAREHOUSE), None
        key = customer_status_key(order.status)
        show_driver = key in ("shipped", "out_for_delivery") and driver
        return {"origin": origin, "destination": destination, "driver": driver if show_driver else None,
                "show_route": bool(show_driver) or key == "out_for_delivery"}

    def estimated_delivery(self, order: Order) -> dict:
        method = order.shipping_method or "standard"
        methods = config.shipping_methods()
        cfg = methods.get(method) or methods["standard"]
        placed = order.placed_at or order.created_at
        return {
            "shipping_method": method, "shipping_method_label": cfg.get("label", method),
            "eta_label": cfg.get("eta"), "placed_at": iso(placed),
            "live_location": self.live_location(order), "minutes_remaining": self.minutes_remaining(order),
        }

    def customer_timeline(self, order: Order) -> list[dict]:
        out = []
        for e in order.delivery_events:
            meta = e.meta or {}
            if meta.get("customer_visible", True) is False:
                continue
            lk = meta.get("logistics")
            is_log = bool(lk and lk in LOGISTICS)
            out.append({
                "status": lk if is_log else customer_status_key(e.status),
                "kind": "logistics" if is_log else "status",
                "title": LOGISTICS[lk] if is_log else (e.title or customer_status_label(e.status)),
                "note": e.note,
                "at": iso(e.created_at),
            })
        return out

    # ── transitions ──
    def transition(self, order: Order, to: str, actor: User | None = None, note: str | None = None,
                   meta: dict | None = None) -> Order:
        from .notifier import Notifier  # local import: notifier needs labels from this module

        meta = meta or {}
        frm = order.status
        if to == "confirmed":
            to = "preparing"
        if to not in allowed_next(frm) and frm != to:
            raise validation_error(status=f"لا يمكن الانتقال من «{status_label(frm)}» إلى «{status_label(to)}».")

        if to in ("preparing", "shipped") and not order.tracking_number:
            order.tracking_number = generate_tracking_number(order)
        if to == "shipped" and not order.delivery_otp:
            order.delivery_otp = generate_otp()
        if to == "out_for_delivery":
            order.out_for_delivery_at = utcnow()
            if not order.delivery_otp:
                order.delivery_otp = generate_otp()
        if to == "delivered":
            order.delivered_at = utcnow()
            order.failure_reason = None
        if to == "failed_delivery":
            order.failed_at = utcnow()
            if meta.get("failure_reason"):
                order.failure_reason = meta["failure_reason"]
        if to == "cancelled":
            order.canceled_at = utcnow()
        order.status = to

        if to == "delivered":
            pay = order.payment
            if pay and pay.payment_method == "cash_on_delivery" and pay.status != "paid":
                pay.status = "paid"
                pay.paid_at = utcnow()
                pay.meta = {**(pay.meta or {}), "collected_on_delivery": True}

        self.record(order, to, customer_status_label(to), actor, {**meta, "from": frm, "customer_visible": True}, note)
        if to == "out_for_delivery":
            self.add_logistics_note(order, "out_with_driver", actor, "خرج مع المندوب للتوصيل")
        self.db.commit()

        if to in NOTIFY_STATUSES:
            n = Notifier(self.db)
            n.notify_local_status(order, to, {"otp": order.delivery_otp, "failure_label": meta.get("failure_label")})
            n.notify_customer_in_app(order, to)
            n.alert_admins_status(order, to)
        return order

    def verify_otp(self, order: Order, otp: str, actor: User | None = None) -> Order:
        if order.status not in ("out_for_delivery", "shipped", "assigned", "picked_up"):
            raise validation_error(otp="الطلب ليس في مرحلة تسمح بالتحقق من رمز الاستلام.")
        if order.delivery_otp_verified_at:
            return order
        if str(order.delivery_otp) != (otp or "").strip():
            order.delivery_otp_attempts = (order.delivery_otp_attempts or 0) + 1
            self.db.commit()
            raise validation_error(otp="رمز الاستلام غير صحيح.")
        order.delivery_otp_verified_at = utcnow()
        order.delivery_otp_attempts = 0
        self.record(order, order.status, "تم التحقق من رمز الاستلام (OTP)", actor,
                    {"otp_verified": True, "customer_visible": True})
        self.db.commit()
        return order

    def store_proof(self, order: Order, signature_path: str | None, photo_path: str | None,
                    actor: User | None = None) -> Order:
        data: dict = {}
        if signature_path:
            order.signature_path = signature_path
            data["signature_path"] = signature_path
        if photo_path:
            order.proof_photo_path = photo_path
            data["proof_photo_path"] = photo_path
        if data:
            self.record(order, order.status, "توقيع / إثبات الاستلام", actor, {**data, "customer_visible": True})
            self.db.commit()
        return order

    def mark_delivered(self, order: Order, otp: str | None, signature_path: str | None, photo_path: str | None,
                       actor: User | None = None, require_otp: bool = True) -> Order:
        if require_otp and not order.delivery_otp_verified_at:
            if not otp:
                raise validation_error(otp="يلزم إدخال رمز الاستلام قبل التسليم.")
            self.verify_otp(order, otp, actor)
        self.store_proof(order, signature_path, photo_path, actor)
        return self.transition(order, "delivered", actor, "مستلم — تم التوقيع/الإثبات")

    def mark_failed(self, order: Order, reason: str, note: str | None = None, actor: User | None = None) -> Order:
        if reason not in FAILURE_REASONS:
            raise validation_error(failure_reason="سبب الفشل غير صالح.")
        label = FAILURE_REASONS[reason]
        return self.transition(order, "failed_delivery", actor, note or label,
                               {"failure_reason": reason, "failure_label": label})
