from __future__ import annotations

from dataclasses import dataclass

from fastapi import Depends, Header, HTTPException
from sqlalchemy.orm import Session

from .db import get_db
from .models import AccessToken, User
from .security import resolve_token


@dataclass
class Auth:
    user: User
    token: AccessToken


def _bearer(authorization: str | None) -> str | None:
    if not authorization:
        return None
    parts = authorization.split(" ", 1)
    return parts[1].strip() if len(parts) == 2 and parts[0].lower() == "bearer" else None


def get_auth(authorization: str | None = Header(default=None), db: Session = Depends(get_db)) -> Auth:
    resolved = resolve_token(db, _bearer(authorization))
    if not resolved:
        raise HTTPException(status_code=401, detail="Unauthenticated.")
    return Auth(user=resolved[0], token=resolved[1])


def current_user(auth: Auth = Depends(get_auth)) -> User:
    return auth.user


def optional_user(authorization: str | None = Header(default=None), db: Session = Depends(get_db)) -> User | None:
    resolved = resolve_token(db, _bearer(authorization))
    return resolved[0] if resolved else None


def admin_user(user: User = Depends(current_user)) -> User:
    if not user.role or user.role.name != "admin":
        raise HTTPException(status_code=403, detail="هذه الصفحة للإدارة فقط.")
    return user
