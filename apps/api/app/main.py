"""Wasla API — FastAPI port of the Laravel 10 backend (same /api and /api/v1 routes)."""
from __future__ import annotations

from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from starlette.exceptions import HTTPException as StarletteHTTPException

from .config import settings
from .db import Base, engine
from .routers import admin, admin_resources, auth, express, external, public, shop, social
from .utils import UPLOAD_ROOT


@asynccontextmanager
async def lifespan(_: FastAPI):
    Base.metadata.create_all(engine)
    yield


app = FastAPI(
    title="Wasla API", version="1.0.0", lifespan=lifespan,
    description="وصلة — سوق إلكتروني سوري: تسوق محلي + متاجر عالمية + طلباتي (توصيل) + لوحة إدارة.",
    docs_url="/api/docs", redoc_url=None, openapi_url="/api/openapi.json",
)
app.add_middleware(CORSMiddleware, allow_origins=[o.strip() for o in settings.cors_origins.split(",") if o.strip()],
                   allow_credentials=True, allow_methods=["*"], allow_headers=["*"])

FIELD_AR = {
    "email": "البريد الإلكتروني", "password": "كلمة المرور", "name": "الاسم", "phone": "الهاتف", "code": "الرمز",
    "quantity": "الكمية", "rating": "التقييم", "question": "السؤال", "reason": "السبب", "url": "الرابط",
}


def _msg(err: dict) -> str:
    t, field = err.get("type", ""), str(err["loc"][-1]) if err.get("loc") else ""
    label = FIELD_AR.get(field, field)
    if t == "missing":
        return f"حقل «{label}» مطلوب."
    if "email" in t or "value_error" in t and field == "email":
        return "البريد الإلكتروني غير صالح."
    if t.startswith("string_too_short"):
        return f"«{label}» قصير جداً (الحد الأدنى {err.get('ctx', {}).get('min_length', '')})."
    if t.startswith("string_too_long"):
        return f"«{label}» طويل جداً."
    if t.startswith("string_pattern"):
        return f"قيمة «{label}» غير صالحة."
    if t in ("int_parsing", "float_parsing", "int_from_float"):
        return f"«{label}» يجب أن يكون رقماً."
    if t.startswith("greater_than") or t.startswith("less_than"):
        return f"قيمة «{label}» خارج النطاق المسموح."
    return err.get("msg", "قيمة غير صالحة.")


@app.exception_handler(RequestValidationError)
async def on_validation(_: Request, exc: RequestValidationError):
    errors: dict[str, list[str]] = {}
    for e in exc.errors():
        errors.setdefault(str(e["loc"][-1]) if e.get("loc") else "body", []).append(_msg(e))
    first = next(iter(errors.values()))[0] if errors else "invalid"
    return JSONResponse({"message": first, "errors": errors}, status_code=422)


@app.exception_handler(StarletteHTTPException)
async def on_http(_: Request, exc: StarletteHTTPException):
    detail = exc.detail
    if isinstance(detail, dict):
        body = detail if ("message" in detail or "errors" in detail) else {"message": str(detail)}
    else:
        body = {"message": str(detail)}
    return JSONResponse(body, status_code=exc.status_code, headers=getattr(exc, "headers", None))


@app.get("/api/health")
def health():
    return {"ok": True, "app": settings.app_name}


app.mount("/storage", StaticFiles(directory=str(UPLOAD_ROOT)), name="storage")

for r in (auth.router, public.router, shop.router, social.router, express.router, external.router, admin_resources.router, admin.router):
    app.include_router(r, prefix="/api")
