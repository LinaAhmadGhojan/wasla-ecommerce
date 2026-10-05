"""Declarative admin resources (categories, brands, vendors, attributes, platforms, coupons, express catalogue, WhatsApp)."""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload

from ..db import get_db
from ..deps import admin_user
from ..models import (
    Attribute, AttributeValue, Brand, Category, City, Collection, CollectionProduct, Country, Coupon, ExpressCategory,
    ExpressMenuItem, ExpressMenuItemExtra, ExpressMenuItemVariant, ExpressStore, ExternalPlatform, Product, ProductQuestion,
    ExpressQuestion, User, Vendor, WhatsappBroadcastMessage, WhatsappGroup,
)
from ..services.whatsapp import WhatsappGatewayClient, WhatsappPublisher
from ..models import utcnow
from ..utils import iso, paginate, unique_slug, validation_error
from .admin_crud import Resource, build, coerce, row_dict, to_bool

router = APIRouter(prefix="/admin", tags=["admin"])


def _count(model, col):
    return lambda db, o: db.scalar(select(func.count(model.id)).where(col == o.id)) or 0


# ───────────────────────────── categories ─────────────────────────────
def cat_extra(o: Category) -> dict:
    return {"parent_name": o.parent.name if o.parent else None}


def cat_protect(db: Session, o: Category) -> str | None:
    n = db.scalar(select(func.count(Product.id)).where(Product.category_id == o.id)) or 0
    return f"لا يمكن حذف تصنيف يحتوي على {n} منتج." if n else None


build(router, "/categories", Resource(
    Category, {"name": "str", "slug": "str", "icon": "str", "description": "str", "parent_id": "int", "image": "str", "is_active": "bool"},
    required=("name",), search=("name", "slug"), slug_from="name", order=Category.id.asc(), extra=cat_extra,
    protect_delete=cat_protect, default_per_page=200))

build(router, "/brands", Resource(
    Brand, {"name": "str", "slug": "str", "logo": "str", "banner": "str", "description": "str", "is_active": "bool"},
    required=("name",), search=("name", "slug"), slug_from="name", order=Brand.name.asc()))

build(router, "/vendors", Resource(
    Vendor, {"owner_id": "int", "store_name": "str", "slug": "str", "legal_name": "str", "contact_name": "str", "contact_email": "str",
             "contact_phone": "str", "description": "str", "logo": "str", "banner": "str", "country_id": "int", "city_id": "int",
             "area": "str", "street_address": "str", "postal_code": "str", "commission_rate": "float", "delivery_fee": "float",
             "return_policy": "str", "status": "str", "is_featured": "bool", "is_verified": "bool", "is_open": "bool"},
    required=("owner_id", "store_name", "commission_rate", "status"), search=("store_name", "slug"), slug_from="store_name",
    extra=lambda o: {"owner_name": o.owner.name if o.owner else None}))

build(router, "/external-platforms", Resource(
    ExternalPlatform, {"name": "str", "slug": "str", "logo": "str", "website": "str", "type": "str", "status": "str", "currency": "str",
                       "country": "str", "commission_rate": "float", "markup_rate": "float", "is_active": "bool"},
    required=("name",), search=("name", "slug"), slug_from="name", order=ExternalPlatform.name.asc()))

build(router, "/coupons", Resource(
    Coupon, {"code": "str", "name": "str", "type": "str", "value": "float", "min_subtotal": "float", "max_discount": "float",
             "usage_limit": "int", "starts_at": "dt", "ends_at": "dt", "is_active": "bool"},
    required=("code", "value"), search=("code", "name")))

build(router, "/collections", Resource(
    Collection, {"name": "str", "slug": "str", "description": "str", "image": "str", "is_active": "bool", "sort_order": "int"},
    required=("name",), search=("name",), slug_from="name", order=Collection.sort_order.asc(),
    extra=lambda o: {"products_count": len(o.products)}))

build(router, "/countries", Resource(Country, {"name": "str", "code": "str", "iso_code": "str", "is_active": "bool"}, required=("name",), search=("name",)))
build(router, "/cities", Resource(City, {"name": "str", "country_id": "int", "is_active": "bool"}, required=("name",), search=("name",)))

# ───────────────────────────── express catalogue ─────────────────────────────
build(router, "/express-categories", Resource(
    ExpressCategory, {"name": "str", "slug": "str", "icon": "str", "image": "str", "description": "str", "sort_order": "int", "is_active": "bool"},
    required=("name",), search=("name",), slug_from="name", order=ExpressCategory.sort_order.asc()))


def store_extra(o: ExpressStore) -> dict:
    return {"category_name": o.category.name if o.category else None}


build(router, "/express-stores", Resource(
    ExpressStore, {"owner_id": "int", "express_category_id": "int", "store_name": "str", "slug": "str", "cuisine": "str",
                   "description": "str", "logo": "str", "banner": "str", "area": "str", "street_address": "str",
                   "delivery_fee_syp": "int", "eta_min_minutes": "int", "eta_max_minutes": "int", "rating": "float",
                   "commission_rate": "float", "status": "str", "is_featured": "bool", "is_verified": "bool", "is_open": "bool"},
    required=("store_name",), search=("store_name", "cuisine"), slug_from="store_name", extra=store_extra))


# express items need nested variants/extras → custom
def _ser_item_admin(o: ExpressMenuItem) -> dict:
    return {
        **row_dict(o),
        "store_name": o.store.store_name if o.store else None,
        "category_name": o.category.name if o.category else None,
        "variants": [row_dict(v) for v in o.variants], "extras": [row_dict(e) for e in o.extras],
    }


ITEM_FIELDS = {"express_store_id": "int", "express_category_id": "int", "name": "str", "slug": "str", "description": "str",
               "unit_label": "str", "serving_note": "str", "ingredients": "str", "image": "str", "price_syp": "int",
               "sale_price_syp": "int", "eta_min_minutes": "int", "is_offer": "bool", "is_featured": "bool", "is_active": "bool",
               "sort_order": "int", "rating": "float"}


def _sync_options(db: Session, item: ExpressMenuItem, body: dict) -> None:
    item.variants.clear()
    item.extras.clear()
    db.flush()
    for i, row in enumerate(body.get("variants") or []):
        label = str(row.get("label") or "").strip()
        price = coerce("int", row.get("price_syp"))
        if not label or price is None:
            continue
        item.variants.append(ExpressMenuItemVariant(
            label=label, unit_label=row.get("unit_label") or None, price_syp=price, sale_price_syp=coerce("int", row.get("sale_price_syp")),
            is_default=to_bool(row.get("is_default", False)), is_active=True, sort_order=i))
    for i, row in enumerate(body.get("extras") or []):
        group, label = str(row.get("group_name") or "").strip(), str(row.get("label") or "").strip()
        if not group or not label:
            continue
        item.extras.append(ExpressMenuItemExtra(group_name=group, label=label, price_delta_syp=coerce("int", row.get("price_delta_syp")) or 0,
                                                is_default=to_bool(row.get("is_default", False)), is_active=True, sort_order=i))


@router.get("/express-items")
def express_items(q: str | None = None, store_id: int | None = None, page: int = 1, per_page: int = 20,
                  db: Session = Depends(get_db), _: User = Depends(admin_user)):
    from sqlalchemy.orm import selectinload
    from ..utils import paginate

    query = select(ExpressMenuItem).options(selectinload(ExpressMenuItem.store), selectinload(ExpressMenuItem.category),
                                            selectinload(ExpressMenuItem.variants), selectinload(ExpressMenuItem.extras))
    if q:
        query = query.where(ExpressMenuItem.name.like(f"%{q}%"))
    if store_id:
        query = query.where(ExpressMenuItem.express_store_id == store_id)
    total = db.scalar(select(func.count()).select_from(query.order_by(None).subquery())) or 0
    rows = db.scalars(query.order_by(ExpressMenuItem.created_at.desc()).limit(per_page).offset((page - 1) * per_page)).all()
    return {"data": [_ser_item_admin(r) for r in rows], "meta": paginate(total, page, per_page)}


@router.get("/express-items/{rid}")
def express_item_show(rid: int, db: Session = Depends(get_db), _: User = Depends(admin_user)):
    o = db.get(ExpressMenuItem, rid)
    if not o:
        raise HTTPException(404, detail="غير موجود")
    return _ser_item_admin(o)


def _item_data(db: Session, body: dict, obj: ExpressMenuItem | None) -> dict:
    data = {k: (coerce(kind, body[k]) if kind != "bool" else to_bool(body[k])) for k, kind in ITEM_FIELDS.items() if k in body}
    if obj is None:
        for req in ("express_store_id", "name", "price_syp"):
            if data.get(req) in (None, ""):
                raise validation_error(**{req: "هذا الحقل مطلوب."})
    if not data.get("slug"):
        if obj is None or "name" in data:
            data["slug"] = unique_slug(db, ExpressMenuItem, (data.get("name") or "") + "-" + str(data.get("express_store_id") or ""),
                                       exclude_id=obj.id if obj else None)
    else:
        data["slug"] = unique_slug(db, ExpressMenuItem, data["slug"], exclude_id=obj.id if obj else None)
    data.setdefault("sort_order", 0) if obj is None else None
    return data


@router.post("/express-items", status_code=201)
def express_item_create(body: dict, db: Session = Depends(get_db), _: User = Depends(admin_user)):
    o = ExpressMenuItem(**_item_data(db, body, None))
    db.add(o)
    db.flush()
    _sync_options(db, o, body)
    db.commit()
    return _ser_item_admin(o)


@router.put("/express-items/{rid}")
def express_item_update(rid: int, body: dict, db: Session = Depends(get_db), _: User = Depends(admin_user)):
    o = db.get(ExpressMenuItem, rid)
    if not o:
        raise HTTPException(404, detail="غير موجود")
    for k, v in _item_data(db, body, o).items():
        setattr(o, k, v)
    if "variants" in body or "extras" in body:
        _sync_options(db, o, body)
    db.commit()
    return _ser_item_admin(o)


@router.delete("/express-items/{rid}")
def express_item_delete(rid: int, db: Session = Depends(get_db), _: User = Depends(admin_user)):
    o = db.get(ExpressMenuItem, rid)
    if not o:
        raise HTTPException(404, detail="غير موجود")
    db.delete(o)
    db.commit()
    return {"ok": True}


# ───────────────────────────── attributes ─────────────────────────────
def _ser_attr(a: Attribute) -> dict:
    return {"id": a.id, "name": a.name, "slug": a.slug, "type": a.type, "values": [{"id": v.id, "value": v.value} for v in a.values]}


@router.get("/attributes")
def attrs_list(db: Session = Depends(get_db), _: User = Depends(admin_user)):
    return {"data": [_ser_attr(a) for a in db.scalars(select(Attribute).order_by(Attribute.name))]}


@router.post("/attributes", status_code=201)
def attrs_create(body: dict, db: Session = Depends(get_db), _: User = Depends(admin_user)):
    name = str(body.get("name") or "").strip()
    if not name:
        raise validation_error(name="هذا الحقل مطلوب.")
    a = Attribute(name=name, slug=unique_slug(db, Attribute, body.get("slug") or name), type=body.get("type") or "text")
    db.add(a)
    db.flush()
    for v in body.get("values") or []:
        v = str(v).strip()
        if v:
            a.values.append(AttributeValue(value=v))
    db.commit()
    return _ser_attr(a)


@router.put("/attributes/{rid}")
def attrs_update(rid: int, body: dict, db: Session = Depends(get_db), _: User = Depends(admin_user)):
    a = db.get(Attribute, rid)
    if not a:
        raise HTTPException(404, detail="غير موجود")
    if body.get("name"):
        a.name = str(body["name"]).strip()
    if body.get("type"):
        a.type = body["type"]
    if body.get("slug"):
        a.slug = unique_slug(db, Attribute, body["slug"], exclude_id=a.id)
    db.commit()
    return _ser_attr(a)


@router.delete("/attributes/{rid}")
def attrs_delete(rid: int, db: Session = Depends(get_db), _: User = Depends(admin_user)):
    a = db.get(Attribute, rid)
    if a:
        db.delete(a)
        db.commit()
    return {"ok": True}


@router.post("/attributes/{rid}/values", status_code=201)
def attr_value_add(rid: int, body: dict, db: Session = Depends(get_db), _: User = Depends(admin_user)):
    a = db.get(Attribute, rid)
    if not a:
        raise HTTPException(404, detail="غير موجود")
    v = str(body.get("value") or "").strip()
    if not v:
        raise validation_error(value="القيمة مطلوبة.")
    if not any(x.value == v for x in a.values):
        a.values.append(AttributeValue(value=v))
        db.commit()
    return _ser_attr(a)


@router.delete("/attributes/{rid}/values/{vid}")
def attr_value_delete(rid: int, vid: int, db: Session = Depends(get_db), _: User = Depends(admin_user)):
    v = db.get(AttributeValue, vid)
    if v and v.attribute_id == rid:
        db.delete(v)
        db.commit()
    return {"ok": True}


# ───────────────────────────── WhatsApp ─────────────────────────────
def _sync_default(db: Session, g: WhatsappGroup, body: dict) -> None:
    if g.is_default:
        db.query(WhatsappGroup).filter(WhatsappGroup.id != g.id).update({"is_default": False})
    if g.admin_phone:
        import re
        g.admin_phone = re.sub(r"\D+", "", g.admin_phone) or None


build(router, "/whatsapp-groups", Resource(
    WhatsappGroup, {"name": "str", "invite_link": "str", "whatsapp_chat_id": "str", "admin_phone": "str", "admin_user_id": "int",
                    "message_template": "str", "is_default": "bool", "is_active": "bool"},
    required=("name",), search=("name",), order=WhatsappGroup.is_default.desc(), after_save=_sync_default))

build(router, "/whatsapp-messages", Resource(
    WhatsappBroadcastMessage, {"title": "str", "category": "str", "body": "str", "sort_order": "int", "is_active": "bool"},
    required=("title", "body"), search=("title", "body"), order=WhatsappBroadcastMessage.sort_order.asc()))


@router.post("/whatsapp-groups/{gid}/sync-chat-id")
def sync_chat_id(gid: int, db: Session = Depends(get_db), _: User = Depends(admin_user)):
    g = db.get(WhatsappGroup, gid)
    if not g:
        raise HTTPException(404, detail="غير موجود")
    gw = WhatsappGatewayClient(db)
    if not gw.status().get("ready"):
        raise HTTPException(422, detail="واتساب غير متصل. اربطيه من WhatsApp Connection أولاً.")
    if g.invite_link:
        resolved = gw.resolve_group_from_invite(g.invite_link)
        if resolved:
            g.whatsapp_chat_id = resolved["id"]
            db.commit()
            return {"ok": True, "message": f"تم ربط المجموعة «{resolved.get('name') or g.name}» — Chat ID: {resolved['id']}"}
    remote = gw.list_groups()
    if not remote:
        raise HTTPException(422, detail=f"ما قدرنا نربط المجموعة. تأكدي إنو الحساب المربوط عضو بالمجموعة «{g.name}».")
    match = next((r for r in remote if (r.get("name") or "").strip().lower() in g.name.lower() or g.name.lower() in (r.get("name") or "").lower()), remote[0])
    g.whatsapp_chat_id = match["id"]
    db.commit()
    return {"ok": True, "message": f"تم ربط المجموعة «{match['name']}» — Chat ID: {match['id']}"}


@router.post("/whatsapp-messages/{mid}/send")
def send_broadcast(mid: int, group_id: int | None = None, db: Session = Depends(get_db), _: User = Depends(admin_user)):
    m = db.get(WhatsappBroadcastMessage, mid)
    if not m:
        raise HTTPException(404, detail="غير موجود")
    group = db.get(WhatsappGroup, group_id) if group_id else None
    try:
        WhatsappPublisher(db).send_broadcast(m, group)
    except RuntimeError as exc:
        raise HTTPException(422, detail=str(exc))
    return {"ok": True, "message": f"تم إرسال «{m.title}».", "send_count": m.send_count}


@router.get("/whatsapp/status")
def wa_status(db: Session = Depends(get_db), _: User = Depends(admin_user)):
    return WhatsappGatewayClient(db).status()


@router.post("/whatsapp/reset")
def wa_reset(db: Session = Depends(get_db), _: User = Depends(admin_user)):
    try:
        WhatsappGatewayClient(db).reset_session()
    except RuntimeError as exc:
        raise HTTPException(422, detail=str(exc))
    return {"ok": True}


@router.get("/whatsapp/groups")
def wa_groups(db: Session = Depends(get_db), _: User = Depends(admin_user)):
    return {"groups": WhatsappGatewayClient(db).list_groups()}


# ───────────────────────────── express food orders ─────────────────────────────
@router.get("/express-orders")
def express_orders_list(status: str | None = None, q: str | None = None, page: int = 1, per_page: int = 20,
                        db: Session = Depends(get_db), _: User = Depends(admin_user)):
    from .express import ser_express_order
    from ..models import ExpressOrder
    st = select(ExpressOrder).options(selectinload(ExpressOrder.items), selectinload(ExpressOrder.store), selectinload(ExpressOrder.user))
    if status:
        st = st.where(ExpressOrder.status == status)
    if q:
        st = st.where(ExpressOrder.reference.like(f"%{q.strip()}%"))
    total = db.scalar(select(func.count()).select_from(st.order_by(None).subquery())) or 0
    rows = db.scalars(st.order_by(ExpressOrder.id.desc()).limit(per_page).offset((max(1, page) - 1) * per_page)).all()
    return {"data": [{**ser_express_order(o), "customer": {"id": o.user.id, "name": o.user.name, "phone": o.user.phone} if o.user else None} for o in rows],
            "meta": paginate(total, page, per_page)}


class ExpressOrderStatusIn(BaseModel):
    status: str = Field(pattern="^(pending|preparing|out_for_delivery|delivered|cancelled)$")
    reason: str | None = None


@router.patch("/express-orders/{oid}/status")
def express_order_status(oid: int, body: ExpressOrderStatusIn, db: Session = Depends(get_db), _: User = Depends(admin_user)):
    from .express import ser_express_order
    from ..models import ExpressOrder
    o = db.scalar(select(ExpressOrder).options(selectinload(ExpressOrder.items), selectinload(ExpressOrder.store)).where(ExpressOrder.id == oid))
    if not o:
        raise HTTPException(404, detail="غير موجود")
    if o.status in ("delivered", "cancelled"):
        raise validation_error(status="الطلب مغلق ولا يمكن تغيير حالته.")
    o.status = body.status
    if body.status == "delivered":
        o.delivered_at = utcnow()
    if body.status == "cancelled":
        o.cancel_reason = body.reason or "ألغاه المتجر"
    db.commit()
    from ..services.notifier import Notifier
    try:
        Notifier(db).push_to_user(o.user, f"طلبك {o.reference}", ser_express_order(o)["status_label"], {"url": f"/express/orders/{o.id}"})
    except Exception:  # noqa: BLE001 — notification is best-effort
        pass
    return {"ok": True, "order": ser_express_order(o)}
