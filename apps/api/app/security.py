from __future__ import annotations

import hashlib
import secrets
from datetime import timedelta

import bcrypt
from sqlalchemy import select
from sqlalchemy.orm import Session

from .config import settings
from .models import AccessToken, User, utcnow


def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode()[:72], bcrypt.gensalt(rounds=10)).decode()


def verify_password(password: str, hashed: str) -> bool:
    try:
        return bcrypt.checkpw(password.encode()[:72], hashed.encode())
    except ValueError:
        return False


def _sha(value: str) -> str:
    return hashlib.sha256(value.encode()).hexdigest()


def issue_token(db: Session, user: User, name: str = "api-token") -> str:
    """Create an opaque bearer token `<id>|<random>`; only its hash is persisted (like Sanctum)."""
    plain = secrets.token_urlsafe(40)
    row = AccessToken(
        user_id=user.id,
        name=name,
        token_hash=_sha(plain),
        expires_at=utcnow() + timedelta(days=settings.token_ttl_days),
    )
    db.add(row)
    db.flush()
    db.commit()
    return f"{row.id}|{plain}"


def resolve_token(db: Session, bearer: str | None) -> tuple[User, AccessToken] | None:
    if not bearer or "|" not in bearer:
        return None
    _, plain = bearer.split("|", 1)
    row = db.scalar(select(AccessToken).where(AccessToken.token_hash == _sha(plain)))
    if not row or (row.expires_at and row.expires_at < utcnow()):
        return None
    user = db.get(User, row.user_id)
    if not user or not user.is_active:
        return None
    if not row.last_used_at or (utcnow() - row.last_used_at).total_seconds() > 300:
        row.last_used_at = utcnow()
        db.commit()
    return user, row


def revoke_tokens(db: Session, user_id: int, except_id: int | None = None) -> None:
    q = db.query(AccessToken).filter(AccessToken.user_id == user_id)
    if except_id:
        q = q.filter(AccessToken.id != except_id)
    q.delete()
    db.commit()


def hash_value(value: str) -> str:
    return _sha(value)
