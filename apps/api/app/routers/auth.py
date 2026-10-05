from __future__ import annotations

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from typing import Annotated

from pydantic import BaseModel, Field, StringConstraints
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import settings
from ..db import get_db
from ..deps import Auth, current_user, get_auth
from ..models import Role, User, utcnow
from ..security import hash_password, issue_token, revoke_tokens, verify_password
from ..services import accounts as acc
from ..utils import save_upload, validation_error

router = APIRouter(prefix="/auth", tags=["auth"])

# Plain pattern (not `EmailStr`): reserved TLDs such as `.test` must stay valid for the demo accounts.
EmailStr = Annotated[str, StringConstraints(pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$", max_length=255, strip_whitespace=True)]


class RegisterIn(BaseModel):
    name: str = Field(min_length=1, max_length=255)
    email: EmailStr
    password: str = Field(min_length=8)
    password_confirmation: str
    phone: str | None = Field(default=None, max_length=30)
    locale: str | None = Field(default=None, pattern="^(ar|en)$")
    preferred_currency: str | None = Field(default=None, pattern="^(SYP|AED|USD)$")
    preferred_channel: str | None = Field(default=None, pattern="^(store|express|both)$")


@router.post("/register", status_code=201)
def register(body: RegisterIn, db: Session = Depends(get_db)):
    if body.password != body.password_confirmation:
        raise validation_error(password="تأكيد كلمة المرور غير مطابق.")
    email = body.email.lower()
    if db.scalar(select(User.id).where(User.email == email)):
        raise validation_error(email="هذا البريد مسجّل مسبقاً.")
    role = db.scalar(select(Role).where(Role.name == "customer"))
    user = User(
        name=body.name, email=email, phone=body.phone, password=hash_password(body.password), role_id=role.id if role else 1,
        is_active=True, locale=body.locale or "ar", preferred_currency=body.preferred_currency or "SYP",
        preferred_channel=body.preferred_channel or "both", privacy_settings=acc.default_privacy(),
        email_verified_at=None if settings.require_email_verification else utcnow(),
    )
    db.add(user)
    db.commit()
    otp = acc.send_otp(db, "email", email, "register", user)
    return {"ok": True, "requires_email_verification": True, "email": email,
            "message": "أنشأنا حسابك. أدخل رمز التأكيد المرسل إلى بريدك لإكمال التسجيل.", "otp": otp}


class VerifyRegIn(BaseModel):
    email: EmailStr
    code: str = Field(max_length=10)


@router.post("/register/verify")
def verify_registration(body: VerifyRegIn, db: Session = Depends(get_db)):
    email = body.email.lower()
    user = db.scalar(select(User).where(User.email == email))
    if not user:
        raise validation_error(email="لا يوجد حساب بهذا البريد.")
    if user.email_verified_at:
        return {"user": acc.serialize_user(user), "token": issue_token(db, user), "message": "البريد مؤكّد مسبقاً."}
    acc.verify_otp(db, "email", email, "register", body.code, user)
    user.email_verified_at = utcnow()
    db.commit()
    return {"ok": True, "message": "تم تأكيد البريد بنجاح. أهلاً بكِ في وصلة.",
            "user": acc.serialize_user(user), "token": issue_token(db, user)}


class EmailIn(BaseModel):
    email: EmailStr


@router.post("/register/resend-otp")
def resend_registration_otp(body: EmailIn, db: Session = Depends(get_db)):
    email = body.email.lower()
    user = db.scalar(select(User).where(User.email == email))
    if not user:
        return {"ok": True, "message": "إذا كان البريد مسجّلاً وغير مؤكّد، سيصلك رمز جديد."}
    if user.email_verified_at:
        return {"ok": True, "message": "هذا البريد مؤكّد مسبقاً. سجّلي الدخول."}
    return {"ok": True, "message": "أرسلنا رمزاً جديداً إلى بريدك.", "otp": acc.send_otp(db, "email", email, "register", user)}


class LoginIn(BaseModel):
    email: EmailStr
    password: str


@router.post("/login")
def login(body: LoginIn, db: Session = Depends(get_db)):
    user = db.scalar(select(User).where(User.email == body.email.lower()))
    if not user or not verify_password(body.password, user.password):
        raise HTTPException(401, detail="بيانات الدخول غير صحيحة.")
    if not user.is_active:
        raise HTTPException(403, detail={"message": "الحساب معطّل مؤقتاً. تواصلي مع وصلة لإعادة التفعيل.", "code": "account_disabled"})
    if settings.require_email_verification and not user.email_verified_at:
        otp = acc.send_otp(db, "email", user.email, "register", user)
        raise HTTPException(403, detail={"message": "يجب تأكيد البريد أولاً. أرسلنا رمزاً جديداً.",
                                         "code": "email_not_verified", "email": user.email, "otp": otp})
    return {"user": acc.serialize_user(user), "token": issue_token(db, user)}


@router.get("/providers")
def providers():
    return {
        "social_enabled": settings.social_login_enabled,
        "google": {"enabled": bool(settings.social_login_enabled and settings.google_client_id), "client_id": settings.google_client_id},
        "apple": {"enabled": bool(settings.social_login_enabled and settings.apple_client_id), "client_id": settings.apple_client_id},
        "require_email_verification": settings.require_email_verification, "otp_expose": settings.otp_expose_in_response,
    }


@router.post("/forgot-password")
def forgot_password(body: EmailIn, db: Session = Depends(get_db)):
    return acc.request_password_reset(db, body.email)


class ResetIn(BaseModel):
    email: EmailStr
    token: str | None = None
    code: str | None = None
    password: str = Field(min_length=8)
    password_confirmation: str


@router.post("/reset-password")
def reset_password(body: ResetIn, db: Session = Depends(get_db)):
    if body.password != body.password_confirmation:
        raise validation_error(password="تأكيد كلمة المرور غير مطابق.")
    if body.code:
        return acc.reset_with_otp(db, body.email, body.code, body.password)
    if not body.token:
        raise validation_error(token="يلزم رمز أو رابط إعادة التعيين.")
    acc.reset_with_token(db, body.email, body.token, body.password)
    return {"ok": True, "message": "تم تعيين كلمة المرور الجديدة. سجّلي الدخول."}


class OtpSendIn(BaseModel):
    channel: str = Field(pattern="^(phone|email)$")
    destination: str = Field(max_length=120)
    purpose: str = Field(pattern="^(login|verify_phone|verify_email|reset|register)$")


@router.post("/otp/send")
def otp_send_public(body: OtpSendIn, db: Session = Depends(get_db)):
    if body.purpose in ("verify_phone", "verify_email"):
        raise HTTPException(401, detail="Unauthenticated.")
    return acc.send_otp(db, body.channel, body.destination, body.purpose)


@router.post("/otp/send-auth")
def otp_send_auth(body: OtpSendIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    return acc.send_otp(db, body.channel, body.destination, body.purpose, user)


class OtpVerifyIn(OtpSendIn):
    code: str = Field(max_length=10)


@router.post("/otp/verify")
def otp_verify_public(body: OtpVerifyIn, db: Session = Depends(get_db)):
    if body.purpose == "login":
        return acc.login_with_otp(db, body.channel, body.destination, body.code)
    acc.verify_otp(db, body.channel, body.destination, body.purpose, body.code)
    return {"ok": True, "user": None, "message": "تم التحقق بنجاح."}


@router.post("/otp/verify-auth")
def otp_verify_auth(body: OtpVerifyIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    acc.verify_otp(db, body.channel, body.destination, body.purpose, body.code, user)
    db.refresh(user)
    return {"ok": True, "user": acc.serialize_user(user), "message": "تم التحقق بنجاح."}


class SocialIn(BaseModel):
    provider: str = Field(pattern="^(google|apple)$")
    id_token: str
    email: EmailStr | None = None
    name: str | None = None


@router.post("/social")
def social(body: SocialIn, db: Session = Depends(get_db)):
    if not settings.social_login_enabled:
        raise HTTPException(503, detail={"message": "تسجيل Google / Apple معلّق حالياً. سجّلي بالإيميل وكلمة المرور.", "code": "social_disabled"})
    if body.provider == "google":
        return acc.login_google(db, body.id_token)
    return acc.login_apple(db, body.id_token, body.email, body.name)


# ── authenticated ──
@router.post("/logout")
def logout(auth: Auth = Depends(get_auth), db: Session = Depends(get_db)):
    db.delete(auth.token)
    db.commit()
    return {"message": "Logged out successfully"}


@router.get("/profile")
def profile(user: User = Depends(current_user)):
    return acc.serialize_user(user)


class ProfileIn(BaseModel):
    name: str = Field(min_length=1, max_length=255)
    email: EmailStr
    phone: str | None = Field(default=None, max_length=30)
    locale: str | None = Field(default=None, pattern="^(ar|en)$")
    preferred_currency: str | None = Field(default=None, pattern="^(SYP|AED|USD)$")
    preferred_channel: str | None = Field(default=None, pattern="^(store|express|both)$")
    privacy_settings: dict | None = None


@router.put("/profile")
def update_profile(body: ProfileIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    email = body.email.lower()
    if email != user.email.lower() and db.scalar(select(User.id).where(User.email == email, User.id != user.id)):
        raise validation_error(email="هذا البريد مستخدم مسبقاً.")
    email_changed = email != user.email.lower()
    phone_changed = (body.phone or None) != user.phone
    user.name, user.email, user.phone = body.name, email, body.phone or None
    for f in ("locale", "preferred_currency", "preferred_channel"):
        v = getattr(body, f)
        if v:
            setattr(user, f, v)
    if body.privacy_settings is not None:
        user.privacy_settings = {**acc.default_privacy(), **(user.privacy_settings or {}), **body.privacy_settings}
    if email_changed:
        user.email_verified_at = None
    if phone_changed:
        user.phone_verified_at = None
    db.commit()
    return acc.serialize_user(user)


class PasswordIn(BaseModel):
    current_password: str
    password: str = Field(min_length=8)
    password_confirmation: str


@router.post("/change-password")
def change_password(body: PasswordIn, auth: Auth = Depends(get_auth), db: Session = Depends(get_db)):
    if body.password != body.password_confirmation:
        raise validation_error(password="تأكيد كلمة المرور غير مطابق.")
    if not verify_password(body.current_password, auth.user.password):
        raise validation_error(current_password="كلمة المرور الحالية غير صحيحة.")
    auth.user.password = hash_password(body.password)
    db.commit()
    revoke_tokens(db, auth.user.id, except_id=auth.token.id)
    return {"ok": True, "message": "تم تغيير كلمة المرور."}


@router.post("/avatar")
async def upload_avatar(avatar: UploadFile = File(...), user: User = Depends(current_user), db: Session = Depends(get_db)):
    user.avatar = await save_upload(avatar, "avatars", max_mb=4)
    db.commit()
    return {"ok": True, "user": acc.serialize_user(user)}


class PrefsIn(BaseModel):
    locale: str | None = Field(default=None, pattern="^(ar|en)$")
    preferred_currency: str | None = Field(default=None, pattern="^(SYP|AED|USD)$")
    preferred_channel: str | None = Field(default=None, pattern="^(store|express|both)$")
    privacy_settings: dict | None = None


@router.put("/preferences")
def update_preferences(body: PrefsIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    for f in ("locale", "preferred_currency", "preferred_channel"):
        v = getattr(body, f)
        if v:
            setattr(user, f, v)
    if body.privacy_settings is not None:
        user.privacy_settings = {**acc.default_privacy(), **(user.privacy_settings or {}), **body.privacy_settings}
    db.commit()
    return acc.serialize_user(user)
