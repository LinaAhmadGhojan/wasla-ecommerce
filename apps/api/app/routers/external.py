"""'Buy from anywhere' — platform browsing, product preview/quote and the customer side of purchase requests."""
from __future__ import annotations

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from .. import config
from ..db import get_db
from ..deps import current_user
from ..models import (
    ExternalPlatform, PurchaseRequest, PurchaseRequestItem, PurchaseRequestPayment, StoreCreditTransaction, User, utcnow,
)
from ..services import external as ext
from ..services.commerce import debit_credit
from ..services.notifier import Notifier
from ..utils import iso, save_upload, validation_error

router = APIRouter(prefix="/v1", tags=["external"])


def _platform_or_404(db: Session, slug: str) -> ExternalPlatform:
    p = db.scalar(select(ExternalPlatform).where(ExternalPlatform.slug == slug, ExternalPlatform.is_active.is_(True)))
    if not p:
        raise HTTPException(404, detail=f"Unknown or inactive platform [{slug}]")
    return p


@router.get("/browse/{platform}/categories")
def categories(platform: str, db: Session = Depends(get_db)):
    p = _platform_or_404(db, platform)
    return {"platform": ext.platform_payload(p), "categories": ext.browse_categories(platform)}


@router.get("/browse/{platform}/products")
def products(platform: str, category: str | None = None, q: str | None = None, page: int = 1, db: Session = Depends(get_db)):
    p = _platform_or_404(db, platform)
    res = ext.browse_products(platform, category, q, max(1, page))
    return {"platform": ext.platform_payload(p), "products": res["data"], "meta": res["meta"]}


@router.get("/browse/{platform}/products/{product_id}")
def product(platform: str, product_id: str, db: Session = Depends(get_db)):
    p = _platform_or_404(db, platform)
    item = ext.browse_product(platform, product_id)
    if not item:
        raise HTTPException(404, detail="Product not found")
    quote = ext.quote_price(db, float(item.get("price") or 0), item.get("currency") or "AED", float(p.markup_rate or 15))
    return {"platform": ext.platform_payload(p), "product": item, "quote": quote, "import_level": config.settings.external_catalog_driver
            if hasattr(config, "settings") else "mock"}


class PreviewIn(BaseModel):
    url: str = Field(min_length=8, max_length=2048)
    manual_name: str | None = Field(default=None, max_length=500)
    manual_price: float | None = Field(default=None, ge=0)
    manual_currency: str | None = Field(default=None, max_length=10)
    manual_image: str | None = Field(default=None, max_length=2048)
    sku: str | None = Field(default=None, max_length=100)
    color: str | None = Field(default=None, max_length=100)
    size: str | None = Field(default=None, max_length=100)


@router.post("/external-products/preview")
def preview(body: PreviewIn, db: Session = Depends(get_db)):
    if not body.url.lower().startswith(("http://", "https://")):
        raise validation_error(url="الرابط لازم يبدأ بـ http:// أو https://")
    return ext.preview_external(db, body.url, {
        "name": body.manual_name, "price": body.manual_price, "currency": body.manual_currency, "image": body.manual_image,
        "sku": body.sku, "color": body.color, "size": body.size})


# ───────────────────────────── purchase requests (customer) ─────────────────────────────
def ser_pr(pr: PurchaseRequest, user: User) -> dict:
    last = pr.payments[-1] if pr.payments else None
    return {
        "id": pr.id, "status": pr.status, "status_label": PurchaseRequest.STATUS_LABELS.get(pr.status, pr.status), "url": pr.url,
        "customer_notes": pr.customer_notes,
        "platform": {"id": pr.platform.id, "name": pr.platform.name} if pr.platform else None,
        "items": [{"id": i.id, "product_name": i.product_name, "variant_data": i.variant_data, "quantity": i.quantity,
                   "final_price_syp": i.final_price_syp} for i in pr.items],
        "final_price_syp": pr.final_price_syp, "estimated_price_syp": pr.estimated_price_syp, "quoted_at": iso(pr.quoted_at),
        "customer_approved_at": iso(pr.customer_approved_at), "order_id": pr.order_id,
        "can_approve": pr.status == "quoted",
        "can_pay": pr.status == "customer_approved" and not (last and last.status == "submitted"),
        "latest_payment": {"id": last.id, "amount_syp": last.amount_syp, "method": last.method,
                           "method_label": config.PAYMENT_LABELS.get(last.method, last.method), "status": last.status,
                           "submitted_at": iso(last.submitted_at)} if last else None,
        "payment_methods": config.PAYMENT_METHODS, "payment_instructions": config.PAYMENT_INSTRUCTIONS,
        "no_receipt_methods": config.PAYMENT_NO_RECEIPT, "store_credit_syp": int(user.store_credit_syp or 0),
        "created_at": iso(pr.created_at),
    }


def _pr_q():
    return select(PurchaseRequest).options(selectinload(PurchaseRequest.items), selectinload(PurchaseRequest.platform),
                                           selectinload(PurchaseRequest.payments), selectinload(PurchaseRequest.customer))


def _own_pr(db: Session, user: User, pr_id: int) -> PurchaseRequest:
    pr = db.scalar(_pr_q().where(PurchaseRequest.id == pr_id))
    if not pr:
        raise HTTPException(404, detail="Not found")
    if pr.customer_id != user.id:
        raise HTTPException(403, detail="This action is unauthorized.")
    return pr


@router.get("/purchase-requests")
def pr_index(user: User = Depends(current_user), db: Session = Depends(get_db)):
    rows = db.scalars(_pr_q().where(PurchaseRequest.customer_id == user.id).order_by(PurchaseRequest.created_at.desc())).all()
    return {"data": [ser_pr(r, user) for r in rows]}


@router.get("/purchase-requests/{pr_id}")
def pr_show(pr_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    return {"data": ser_pr(_own_pr(db, user, pr_id), user)}


class PrItemIn(BaseModel):
    product_name: str = Field(min_length=1, max_length=500)
    external_product_id: int | None = None
    variant_data: dict | None = None
    quantity: int = Field(ge=1)


class PrIn(BaseModel):
    platform_id: int | None = None
    url: str | None = Field(default=None, max_length=2048)
    customer_notes: str | None = Field(default=None, max_length=2000)
    items: list[PrItemIn] = Field(min_length=1)


@router.post("/purchase-requests", status_code=201)
def pr_store(body: PrIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    pr = PurchaseRequest(customer_id=user.id, platform_id=body.platform_id, url=body.url, customer_notes=body.customer_notes, status="pending")
    db.add(pr)
    db.flush()
    for i in body.items:
        db.add(PurchaseRequestItem(purchase_request_id=pr.id, product_name=i.product_name, external_product_id=i.external_product_id,
                                   variant_data=i.variant_data, quantity=i.quantity))
    db.commit()
    db.expire_all()
    pr = _own_pr(db, user, pr.id)
    Notifier(db).notify_external_created(pr)
    Notifier(db).push_admin("purchase_request", f"طلب شراء خارجي #{pr.id}", user.name, None, f"/admin/purchase-requests/{pr.id}", {"id": pr.id})
    return {"data": ser_pr(pr, user)}


@router.post("/purchase-requests/{pr_id}/approve")
def pr_approve(pr_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    pr = _own_pr(db, user, pr_id)
    if pr.status != "quoted":
        raise validation_error(status="لا يمكن الموافقة إلا على عرض سعر جاهز.")
    if pr.final_price_syp is None:
        raise validation_error(quote="عرض السعر غير مكتمل بعد.")
    pr.status, pr.customer_approved_at = "customer_approved", utcnow()
    db.commit()
    Notifier(db).notify_external_status(pr)
    return {"data": ser_pr(pr, user)}


class RejectIn(BaseModel):
    reason: str | None = Field(default=None, max_length=500)


@router.post("/purchase-requests/{pr_id}/reject")
def pr_reject(pr_id: int, body: RejectIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    pr = _own_pr(db, user, pr_id)
    if pr.status != "quoted":
        raise validation_error(status="لا يمكن الرفض إلا على عرض سعر.")
    pr.status = "rejected"
    pr.customer_notes = ((pr.customer_notes or "") + (f"\nرفض: {body.reason}" if body.reason else "")).strip()
    db.commit()
    return {"data": ser_pr(pr, user)}


@router.post("/purchase-requests/{pr_id}/payment")
async def pr_payment(pr_id: int, method: str = Form(...), amount_syp: int | None = Form(default=None),
                     customer_notes: str | None = Form(default=None), receipt: UploadFile | None = File(default=None),
                     user: User = Depends(current_user), db: Session = Depends(get_db)):
    pr = _own_pr(db, user, pr_id)
    if method not in config.PAYMENT_METHODS:
        raise validation_error(method="طريقة الدفع غير صالحة.")
    if pr.status != "customer_approved":
        raise validation_error(status="يجب الموافقة على العرض قبل الدفع.")
    if any(p.status == "submitted" for p in pr.payments):
        raise validation_error(payment="يوجد دفعة بانتظار التأكيد مسبقاً.")
    amount = int(amount_syp or pr.final_price_syp or 0)
    if amount <= 0:
        raise validation_error(amount_syp="المبلغ غير صالح.")
    if method == "store_credit":
        if user.store_credit_syp < amount:
            raise validation_error(method=f"رصيد وصلة غير كافٍ (رصيدك: {int(user.store_credit_syp):,} ل.س).")
        pay = PurchaseRequestPayment(purchase_request_id=pr.id, amount_syp=amount, method=method, status="confirmed",
                                     customer_notes=customer_notes, submitted_at=utcnow(), confirmed_at=utcnow())
        db.add(pay)
        db.flush()
        debit_credit(db, user, amount, StoreCreditTransaction.TYPE_PAYMENT, pay, f"خصم مقابل طلب #{pr.id}")
        pr.status = "paid"
    else:
        path = None
        if receipt and receipt.filename and method not in config.PAYMENT_NO_RECEIPT:
            path = await save_upload(receipt, "receipts", max_mb=5)
        db.add(PurchaseRequestPayment(purchase_request_id=pr.id, amount_syp=amount, method=method, status="submitted",
                                      receipt_path=path, customer_notes=customer_notes, submitted_at=utcnow()))
        Notifier(db).push_admin("payment_receipt", f"إثبات دفع لطلب شراء #{pr.id}", user.name, None, f"/admin/purchase-requests/{pr.id}", {"id": pr.id})
    db.commit()
    db.expire_all()  # reload relationships (payments) added above
    pr = _own_pr(db, user, pr.id)
    return {"data": ser_pr(pr, user)}
