"""CustomerAccountService — profile serialisation, OTP flows, password reset, social login."""
from __future__ import annotations

import hashlib
import random
import secrets
from datetime import timedelta

import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import settings
from ..models import AuthOtp, PasswordResetToken, Role, User, utcnow
from ..security import hash_password, issue_token, revoke_tokens
from ..utils import media_url, validation_error
from .commerce import mask_email
from .notifier import send_email

DEFAULT_PRIVACY = {
    "share_activity": False, "marketing_emails": True, "marketing_sms": False,
    "order_notifications": True, "promo_notifications": True, "show_reviews_public": True,
}


def default_privacy() -> dict:
    return dict(DEFAULT_PRIVACY)


def serialize_user(u: User) -> dict:
    return {
        "id": u.id, "name": u.name, "email": u.email, "phone": u.phone,
        "phone_verified": bool(u.phone_verified_at), "email_verified": bool(u.email_verified_at),
        "avatar": media_url(u.avatar), "avatar_path": u.avatar, "locale": u.locale or "ar",
        "preferred_currency": u.preferred_currency or "SYP", "preferred_channel": u.preferred_channel or "both",
        "privacy_settings": {**DEFAULT_PRIVACY, **(u.privacy_settings or {})},
        "store_credit_syp": int(u.store_credit_syp or 0), "is_active": bool(u.is_active),
        "has_google": bool(u.google_id), "has_apple": bool(u.apple_id), "role": u.role.name if u.role else None,
    }


def mask_destination(channel: str, dest: str) -> str:
    if channel == "email" and "@" in dest:
        return mask_email(dest)
    n = len(dest)
    if n <= 4:
        return "*" * n
    return dest[:3] + "*" * max(3, n - 5) + dest[-2:]


def send_otp(db: Session, channel: str, destination: str, purpose: str, user: User | None = None) -> dict:
    destination = destination.strip()
    if channel == "email":
        destination = destination.lower()
    db.query(AuthOtp).filter(AuthOtp.destination == destination, AuthOtp.purpose == purpose,
                             AuthOtp.consumed_at.is_(None)).update({"consumed_at": utcnow()})
    code = str(random.SystemRandom().randint(100000, 999999))
    ttl = max(3, settings.otp_ttl_minutes)
    otp = AuthOtp(channel=channel, destination=destination, purpose=purpose, code=code,
                  user_id=user.id if user else None, expires_at=utcnow() + timedelta(minutes=ttl))
    db.add(otp)
    db.commit()
    message = f"رمز التحقق من وصلة: {code}\nصالح لـ {ttl} دقائق."
    if channel == "email":
        send_email(db, destination, "رمز التحقق — وصلة", message)
    else:
        from ..models import MailOutbox
        db.add(MailOutbox(channel="whatsapp", to_address=destination, subject="OTP", body=message, status="logged"))
        db.commit()
    payload = {
        "ok": True, "channel": channel, "destination": mask_destination(channel, destination),
        "expires_in_seconds": ttl * 60,
        "message": "أرسلنا رمز التحقق إلى رقمك." if channel == "phone" else "أرسلنا رمز التحقق إلى بريدك.",
    }
    if settings.otp_expose_in_response:
        payload["dev_code"] = code
    return payload


def verify_otp(db: Session, channel: str, destination: str, purpose: str, code: str, user: User | None = None) -> AuthOtp:
    destination = destination.strip().lower() if channel == "email" else destination.strip()
    otp = db.scalar(select(AuthOtp).where(
        AuthOtp.channel == channel, AuthOtp.destination == destination, AuthOtp.purpose == purpose,
        AuthOtp.consumed_at.is_(None)).order_by(AuthOtp.id.desc()))
    if not otp:
        raise validation_error(code="لا يوجد رمز تحقق صالح. اطلبي رمزاً جديداً.")
    if otp.expires_at < utcnow():
        raise validation_error(code="انتهت صلاحية الرمز.")
    if otp.attempts >= 5:
        raise validation_error(code="تم تجاوز عدد المحاولات. اطلبي رمزاً جديداً.")
    if otp.code != code.strip():
        otp.attempts += 1
        db.commit()
        raise validation_error(code="رمز التحقق غير صحيح.")
    otp.consumed_at = utcnow()
    if user and purpose == "verify_phone":
        user.phone, user.phone_verified_at = destination, utcnow()
    if user and purpose == "verify_email":
        user.email, user.email_verified_at = destination, utcnow()
    db.commit()
    return otp


def login_with_otp(db: Session, channel: str, destination: str, code: str) -> dict:
    verify_otp(db, channel, destination, "login", code)
    user = db.scalar(select(User).where(User.email == destination.lower())) if channel == "email" \
        else db.scalar(select(User).where(User.phone == destination.strip()))
    if not user:
        raise validation_error(destination="لا يوجد حساب مرتبط بهذه البيانات.")
    if not user.is_active:
        raise validation_error(destination="الحساب معطّل مؤقتاً.")
    if channel == "phone" and not user.phone_verified_at:
        user.phone_verified_at = utcnow()
    if channel == "email" and not user.email_verified_at:
        user.email_verified_at = utcnow()
    db.commit()
    return {"user": serialize_user(user), "token": issue_token(db, user)}


def request_password_reset(db: Session, email: str) -> dict:
    email = email.strip().lower()
    user = db.scalar(select(User).where(User.email == email))
    if user and user.is_active:
        token = secrets.token_urlsafe(32)
        row = db.get(PasswordResetToken, email)
        digest = hashlib.sha256(token.encode()).hexdigest()
        if row:
            row.token_hash, row.created_at = digest, utcnow()
        else:
            db.add(PasswordResetToken(email=email, token_hash=digest))
        db.commit()
        link = f"{settings.app_url}/reset-password?token={token}&email={email}"
        otp = send_otp(db, "email", email, "reset", user)  # OTP fallback (same e-mail flow as the Laravel app)
        send_email(db, email, "إعادة تعيين كلمة المرور — وصلة", f"اضغطي على الرابط لإعادة التعيين:\n{link}\n\nأو استخدمي الرمز: {otp.get('dev_code', '******')}")
        if settings.otp_expose_in_response:
            return {"ok": True, "message": "إذا كان البريد مسجّلاً، ستصلك تعليمات إعادة التعيين.", "dev_code": otp.get("dev_code"), "dev_link": link}
    return {"ok": True, "message": "إذا كان البريد مسجّلاً، ستصلك تعليمات إعادة التعيين."}


def reset_with_token(db: Session, email: str, token: str, password: str) -> None:
    email = email.strip().lower()
    row = db.get(PasswordResetToken, email)
    if not row or row.token_hash != hashlib.sha256(token.encode()).hexdigest() or (utcnow() - row.created_at) > timedelta(hours=1):
        raise validation_error(token="رابط إعادة التعيين غير صالح أو منتهٍ.")
    user = db.scalar(select(User).where(User.email == email))
    if not user:
        raise validation_error(token="رابط إعادة التعيين غير صالح أو منتهٍ.")
    user.password = hash_password(password)
    db.delete(row)
    db.commit()
    revoke_tokens(db, user.id)


def reset_with_otp(db: Session, email: str, code: str, password: str) -> dict:
    email = email.strip().lower()
    verify_otp(db, "email", email, "reset", code)
    user = db.scalar(select(User).where(User.email == email))
    if not user:
        raise validation_error(email="لا يوجد حساب بهذا البريد.")
    user.password = hash_password(password)
    db.commit()
    revoke_tokens(db, user.id)
    return {"user": serialize_user(user), "token": issue_token(db, user)}


def _upsert_social(db: Session, provider: str, provider_id: str, email: str, name: str, avatar: str | None) -> dict:
    col = User.google_id if provider == "google" else User.apple_id
    user = db.scalar(select(User).where(col == provider_id)) or db.scalar(select(User).where(User.email == email))
    if not user:
        role = db.scalar(select(Role).where(Role.name == "customer"))
        user = User(name=name, email=email, password=hash_password(secrets.token_urlsafe(24)), role_id=role.id if role else 1,
                    is_active=True, email_verified_at=utcnow(), locale="ar", preferred_currency="SYP",
                    privacy_settings=default_privacy())
        db.add(user)
    elif not user.is_active:
        raise validation_error(provider="الحساب معطّل مؤقتاً.")
    setattr(user, "google_id" if provider == "google" else "apple_id", provider_id)
    user.email_verified_at = user.email_verified_at or utcnow()
    if avatar and not user.avatar:
        user.avatar = avatar
    db.commit()
    return {"user": serialize_user(user), "token": issue_token(db, user)}


def login_google(db: Session, id_token: str) -> dict:
    if not settings.google_client_id:
        raise validation_error(provider="تسجيل Google غير مفعّل. أضيفي WASLA_GOOGLE_CLIENT_ID في .env")
    r = httpx.get("https://oauth2.googleapis.com/tokeninfo", params={"id_token": id_token}, timeout=10)
    if not r.is_success:
        raise validation_error(id_token="رمز Google غير صالح.")
    p = r.json()
    if p.get("aud") != settings.google_client_id:
        raise validation_error(id_token="رمز Google لا يطابق تطبيق وصلة.")
    if not p.get("sub") or not p.get("email"):
        raise validation_error(id_token="بيانات Google ناقصة.")
    return _upsert_social(db, "google", str(p["sub"]), p["email"].lower(), p.get("name") or p.get("given_name") or "مستخدم وصلة", p.get("picture"))


def login_apple(db: Session, id_token: str, email: str | None, name: str | None) -> dict:
    import base64
    import json

    if not settings.apple_client_id:
        raise validation_error(provider="تسجيل Apple غير مفعّل. أضيفي WASLA_APPLE_CLIENT_ID في .env")
    parts = id_token.split(".")
    if len(parts) < 2:
        raise validation_error(id_token="رمز Apple غير صالح.")
    try:
        payload = json.loads(base64.urlsafe_b64decode(parts[1] + "=" * (-len(parts[1]) % 4)))
    except Exception:  # noqa: BLE001
        raise validation_error(id_token="رمز Apple غير صالح.")
    if payload.get("aud") != settings.apple_client_id:
        raise validation_error(id_token="رمز Apple لا يطابق التطبيق.")
    sub = str(payload.get("sub") or "")
    if not sub:
        raise validation_error(id_token="بيانات Apple ناقصة.")
    mail = (payload.get("email") or email or f"apple_{sub}@privaterelay.appleid.com").lower()
    return _upsert_social(db, "apple", sub, mail, name or "مستخدم وصلة", None)
