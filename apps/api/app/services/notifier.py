"""Notifications: WhatsApp to customers, admin dashboard alerts, in-app (DB) notifications, FCM push, e-mail outbox."""
from __future__ import annotations

import logging
import re
import smtplib
import uuid
from email.message import EmailMessage

from sqlalchemy.orm import Session

from ..config import settings
from ..models import (
    AdminAlert, DeviceToken, MailOutbox, Notification, Order, PurchaseRequest, User, utcnow,
)
from . import delivery as dl
from .whatsapp import WhatsappGatewayClient

log = logging.getLogger("wasla.notify")


def send_email(db: Session, to: str, subject: str, body: str) -> None:
    """Send through SMTP when configured; always keep a copy in the outbox (visible in admin)."""
    status = "logged"
    if settings.smtp_host:
        try:
            msg = EmailMessage()
            msg["From"], msg["To"], msg["Subject"] = settings.mail_from, to, subject
            msg.set_content(body)
            with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=10) as s:
                s.starttls()
                if settings.smtp_user:
                    s.login(settings.smtp_user, settings.smtp_password or "")
                s.send_message(msg)
            status = "sent"
        except Exception as exc:  # noqa: BLE001
            log.warning("smtp failed: %s", exc)
            status = "failed"
    db.add(MailOutbox(channel="email", to_address=to, subject=subject, body=body, status=status))
    db.commit()


def _digits(phone: str | None) -> str | None:
    d = re.sub(r"\D+", "", phone or "")
    return d or None


class Notifier:
    def __init__(self, db: Session):
        self.db = db
        self.whatsapp = WhatsappGatewayClient(db)

    # ── WhatsApp to customers ──
    def _send_wa(self, phone: str | None, message: str) -> None:
        if not phone:
            log.info("WhatsApp skipped: no customer phone")
            return
        try:
            self.whatsapp.send(message, phone=phone)
        except Exception as exc:  # noqa: BLE001
            log.warning("WhatsApp send failed: %s", exc)

    def _order_phone(self, order: Order) -> str | None:
        return _digits((order.shipping_address.phone if order.shipping_address else None) or (order.user.phone if order.user else None))

    def notify_local_order_created(self, order: Order) -> None:
        track = f"{settings.app_url}/orders/{order.id}/track"
        label = dl.customer_status_label(order.status)
        if order.status == "preparing":
            msg = f"وصلة ✓\nتم تأكيد طلبك #{order.id}.\nالحالة: {label}\nبدأنا التحضير.\n{track}"
        else:
            msg = f"وصلة ✓\nاستلمنا طلبك #{order.id}.\nالحالة: {label}\nمنؤكّد الدفع ونبلّش التجهيز.\n{track}"
        self._send_wa(self._order_phone(order), msg)

    def notify_local_status(self, order: Order, status: str, extra: dict | None = None) -> None:
        extra = extra or {}
        if status in ("assigned", "picked_up"):
            return
        label = dl.customer_status_label(status)
        track = f"{settings.app_url}/orders/{order.id}/track"
        otp = extra.get("otp") or order.delivery_otp
        oid = order.id
        msgs = {
            "confirmed": f"وصلة ✓\nطلبك #{oid}: *{label}*\nعم نجهّز طلبك.\n{track}",
            "preparing": f"وصلة ✓\nطلبك #{oid}: *{label}*\nعم نجهّز طلبك.\n{track}",
            "shipped": f"وصلة\nطلبك #{oid}: *تم الشحن*\n" + (f"رمز الاستلام عند التوصيل: *{otp}*\n" if otp else "") + track,
            "out_for_delivery": f"وصلة 🚗\nطلبك #{oid}: *خرج للتسليم*\n" + (f"رمز الاستلام: *{otp}*\n" if otp else "") + f"جهّزي التوقيع عند الاستلام.\n{track}",
            "delivered": f"وصلة ✓\nطلبك #{oid}: *مستلم*\nشكراً لتسوقك معنا!",
            "failed_delivery": f"وصلة\nطلبك #{oid}: تعذّر التسليم" + (f" ({extra['failure_label']})" if extra.get("failure_label") else "") + f"\nمنعيد المحاولة.\n{track}",
            "cancelled": f"وصلة\nتم إلغاء طلبك #{oid}.",
            "returned": f"وصلة\nطلبك #{oid} مرتجع.",
            "pending": f"وصلة\nطلبك #{oid}: بانتظار التأكيد.\n{track}",
        }
        self._send_wa(self._order_phone(order), msgs.get(status, f"وصلة\nتحديث طلب #{oid}: {label}\n{track}"))

    def notify_external_created(self, pr: PurchaseRequest) -> None:
        if pr.order_id:
            return
        src = pr.platform.name if pr.platform else "خارجي"
        self._send_wa(_digits(pr.customer.phone if pr.customer else None), f"وصلة ✓\nاستلمنا طلبك من {src} #{pr.id}.")

    def notify_external_status(self, pr: PurchaseRequest) -> None:
        src = pr.platform.name if pr.platform else "خارجي"
        phone = _digits(pr.customer.phone if pr.customer else None)
        if pr.order_id:
            if pr.status == "received":
                self._send_wa(phone, f"وصلة\nصنف {src} ضمن طلبك #{pr.order_id} وصل المستودع — رح يتكمّل التجهيز/الشحن.")
            return
        label = PurchaseRequest.STATUS_LABELS.get(pr.status, pr.status)
        link = f"{settings.app_url}/my-requests"
        msg = {
            "quoted": f"وصلة\nعرض سعر لطلب {src} #{pr.id}\n{link}",
            "paid": f"وصلة ✓\nتم دفع طلب {src} #{pr.id}",
            "received": f"وصلة ✓\nطلب {src} #{pr.id} وصل المستودع",
        }.get(pr.status, f"وصلة\nتحديث {src} #{pr.id}: {label}")
        self._send_wa(phone, msg)

    # ── admin alerts ──
    def push_admin(self, type_: str, title: str, body: str | None = None, speak: str | None = None,
                   action_url: str | None = None, meta: dict | None = None) -> AdminAlert:
        a = AdminAlert(type=type_, title=title, body=body, speak_text=speak, action_url=action_url, meta=meta or None)
        self.db.add(a)
        self.db.commit()
        return a

    def alert_admins_new_order(self, order: Order) -> AdminAlert:
        sources = " + ".join(dict.fromkeys(self._item_source(i) for i in order.items)) or "وصلة"
        customer = order.user.name if order.user else "زبون"
        total = f"{order.total:,.2f} د.إ"
        status = dl.customer_status_label(order.status)
        return self.push_admin(
            "order_new", f"طلب جديد #{order.id}", f"{customer} · {sources} · {total} · {status}",
            f"وصلك طلب جديد رقم {order.id} من {customer}", f"/admin/orders/{order.id}",
            {"order_id": order.id, "status": order.status, "sources": sources},
        )

    @staticmethod
    def _item_source(item) -> str:
        if item.source_type == "external":
            return item.platform.name if item.platform else "خارجي"
        return "وصلة"

    def alert_admins_status(self, order: Order, status: str) -> AdminAlert | None:
        if status not in ("preparing", "shipped", "out_for_delivery", "delivered", "failed_delivery", "cancelled"):
            return None
        return self.push_admin("order_status", f"تحديث طلب #{order.id}",
                               f"الحالة صارت: {dl.customer_status_label(status)}", None,
                               f"/admin/orders/{order.id}", {"order_id": order.id, "status": status})

    # ── customer in-app + push ──
    def notify_customer_in_app(self, order: Order, status: str, extra: str | None = None) -> None:
        user = order.user
        if not user:
            return
        label = dl.customer_status_label(status)
        titles = {
            "pending": "استلمنا طلبك", "preparing": "طلبك قيد التجهيز", "confirmed": "طلبك قيد التجهيز",
            "shipped": "تم شحن طلبك", "out_for_delivery": "طلبك خرج للتسليم", "delivered": "تم استلام طلبك",
            "failed_delivery": "تعذّر تسليم طلبك", "cancelled": "تم إلغاء طلبك",
        }
        title = titles.get(status, f"تحديث طلب #{order.id}")
        body = extra or f"الحالة: {label}"
        self.db.add(Notification(
            id=str(uuid.uuid4()), type="order_status", user_id=user.id,
            data={"order_id": order.id, "status": status, "status_label": label, "title": title,
                  "body": body, "action_url": f"/orders/{order.id}/track"},
        ))
        self.db.commit()
        self.push_to_user(user, title, body, {"type": "order_status", "order_id": str(order.id), "status": status})

    def push_to_user(self, user: User, title: str, body: str, data: dict | None = None, app: str = "customer") -> dict:
        if not (settings.firebase_enabled and settings.firebase_project_id and settings.firebase_credentials):
            return {"sent": 0, "skipped": True}
        tokens = [t.token for t in self.db.query(DeviceToken).filter(DeviceToken.user_id == user.id, DeviceToken.app == app)]
        if not tokens:
            return {"sent": 0, "skipped": False, "reason": "no_tokens"}
        # FCM HTTP v1 requires a Google OAuth token (service-account). Wire google-auth here when enabling Firebase.
        log.info("FCM would send %s to %d device(s)", title, len(tokens))
        self.db.add(MailOutbox(channel="push", to_address=f"user:{user.id}", subject=title, body=body, status="logged"))
        self.db.commit()
        return {"sent": 0, "skipped": False, "queued": len(tokens)}
