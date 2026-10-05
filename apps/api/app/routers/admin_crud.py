"""Generic admin CRUD factory — keeps the ~20 simple admin resources (categories, brands, vendors, …) declarative."""
from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime
from typing import Any, Callable

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy import func, or_, select
from sqlalchemy import inspect as sa_inspect
from sqlalchemy.orm import Session

from ..db import get_db
from ..deps import admin_user
from ..models import User
from ..utils import iso, paginate, unique_slug, validation_error


def to_bool(v: Any) -> bool:
    if isinstance(v, bool):
        return v
    return str(v).lower() in ("1", "true", "yes", "on")


def coerce(kind: str, v: Any) -> Any:
    if v is None or v == "":
        return None
    try:
        if kind == "int":
            return int(float(str(v).replace(",", "").replace("،", "")))
        if kind == "float":
            return float(str(v).replace(",", "").replace("،", ""))
        if kind == "bool":
            return to_bool(v)
        if kind == "dt":
            return datetime.fromisoformat(str(v).replace("Z", "+00:00")).replace(tzinfo=None)
        if kind == "json":
            return v
    except (ValueError, TypeError):
        raise validation_error(**{"value": f"قيمة غير صالحة: {v}"})
    return str(v).strip() if isinstance(v, str) else v


def row_dict(obj: Any, extra: Callable[[Any], dict] | None = None) -> dict:
    out: dict = {}
    for attr in sa_inspect(obj).mapper.column_attrs:
        val = getattr(obj, attr.key)
        out[attr.columns[0].name] = iso(val) if isinstance(val, datetime) else val
    if extra:
        out.update(extra(obj))
    return out


@dataclass
class Resource:
    model: Any
    fields: dict[str, str]                       # column -> kind
    required: tuple[str, ...] = ()
    search: tuple[str, ...] = ()
    slug_from: str | None = None                 # fill `slug` from this field when blank
    order: Any = None
    filters: dict[str, str] = field(default_factory=dict)  # query param -> column
    extra: Callable[[Any], dict] | None = None   # additional serialised keys
    protect_delete: Callable[[Session, Any], str | None] | None = None
    after_save: Callable[[Session, Any, dict], None] | None = None
    default_per_page: int = 20


def build(router: APIRouter, prefix: str, r: Resource) -> None:
    M = r.model

    @router.get(prefix, name=f"{prefix}-list")
    def list_(request: Request, db: Session = Depends(get_db), _: User = Depends(admin_user)):
        qp = request.query_params
        q = select(M)
        term = (qp.get("q") or "").strip()
        if term and r.search:
            q = q.where(or_(*[getattr(M, c).like(f"%{term}%") for c in r.search]))
        for param, col in r.filters.items():
            if qp.get(param) not in (None, ""):
                q = q.where(getattr(M, col) == coerce(r.fields.get(col, "str"), qp[param]))
        total = db.scalar(select(func.count()).select_from(q.order_by(None).subquery())) or 0
        page = max(1, int(qp.get("page") or 1))
        per = min(200, max(1, int(qp.get("per_page") or r.default_per_page)))
        q = q.order_by(r.order if r.order is not None else M.id.desc()).limit(per).offset((page - 1) * per)
        return {"data": [row_dict(o, r.extra) for o in db.scalars(q)], "meta": paginate(total, page, per)}

    @router.get(prefix + "/{rid}", name=f"{prefix}-show")
    def show(rid: int, db: Session = Depends(get_db), _: User = Depends(admin_user)):
        o = db.get(M, rid)
        if not o:
            raise HTTPException(404, detail="غير موجود")
        return row_dict(o, r.extra)

    def clean(db: Session, body: dict, obj: Any | None) -> dict:
        data: dict = {}
        for col, kind in r.fields.items():
            if col in body:
                data[col] = coerce(kind, body[col]) if kind != "bool" else to_bool(body[col])
        for col in r.required:
            if obj is None and (data.get(col) in (None, "")):
                raise validation_error(**{col: "هذا الحقل مطلوب."})
            if obj is not None and col in data and data[col] in (None, ""):
                raise validation_error(**{col: "هذا الحقل مطلوب."})
        if r.slug_from and "slug" in r.fields:
            if not data.get("slug"):
                src = data.get(r.slug_from) or (getattr(obj, r.slug_from) if obj else "")
                if obj is None or "slug" in body:
                    data["slug"] = unique_slug(db, M, src, exclude_id=obj.id if obj else None)
            else:
                data["slug"] = unique_slug(db, M, data["slug"], exclude_id=obj.id if obj else None)
        return data

    @router.post(prefix, status_code=201, name=f"{prefix}-create")
    def create(body: dict, db: Session = Depends(get_db), _: User = Depends(admin_user)):
        data = clean(db, body, None)
        o = M(**data)
        db.add(o)
        db.flush()
        if r.after_save:
            r.after_save(db, o, body)
        db.commit()
        return row_dict(o, r.extra)

    @router.put(prefix + "/{rid}", name=f"{prefix}-update")
    def update(rid: int, body: dict, db: Session = Depends(get_db), _: User = Depends(admin_user)):
        o = db.get(M, rid)
        if not o:
            raise HTTPException(404, detail="غير موجود")
        for k, v in clean(db, body, o).items():
            setattr(o, k, v)
        if r.after_save:
            r.after_save(db, o, body)
        db.commit()
        return row_dict(o, r.extra)

    @router.delete(prefix + "/{rid}", name=f"{prefix}-delete")
    def delete(rid: int, db: Session = Depends(get_db), _: User = Depends(admin_user)):
        o = db.get(M, rid)
        if not o:
            raise HTTPException(404, detail="غير موجود")
        if r.protect_delete and (msg := r.protect_delete(db, o)):
            raise HTTPException(422, detail=msg)
        db.delete(o)
        db.commit()
        return {"ok": True}
