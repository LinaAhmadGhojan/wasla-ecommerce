"""Runtime settings (env) + static business configuration ported from the Laravel `config/*.php` files."""
from __future__ import annotations

from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

BASE_DIR = Path(__file__).resolve().parent.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_prefix="WASLA_", extra="ignore")

    app_name: str = "Wasla"
    app_url: str = "http://localhost:3030"
    api_url: str = "http://localhost:8030"
    database_url: str = f"sqlite:///{BASE_DIR / 'wasla.db'}"
    secret_key: str = "change-me-in-production"
    token_ttl_days: int = 60
    cors_origins: str = "http://localhost:3030,http://127.0.0.1:3030,http://localhost:3000"
    upload_dir: str = str(BASE_DIR / "uploads")

    # auth
    social_login_enabled: bool = False
    require_email_verification: bool = True
    otp_ttl_minutes: int = 10
    # Demo/dev: return the OTP in the API response so the UI can show it (no SMTP needed).
    otp_expose_in_response: bool = True
    google_client_id: str | None = None
    apple_client_id: str | None = None

    # mail (optional — otherwise every mail lands in the admin "outbox")
    smtp_host: str | None = None
    smtp_port: int = 587
    smtp_user: str | None = None
    smtp_password: str | None = None
    mail_from: str = "no-reply@wasla.test"

    # integrations
    whatsapp_gateway_url: str | None = None
    whatsapp_gateway_token: str | None = None
    whatsapp_include_product_url: bool = True
    firebase_enabled: bool = False
    firebase_project_id: str | None = None
    firebase_credentials: str | None = None
    external_catalog_driver: str = "mock"  # mock | searchapi | otapi
    searchapi_key: str | None = None
    image_search_driver: str = "local"  # local | clip
    image_search_clip_url: str | None = None
    image_search_limit: int = 24
    image_search_min_score: float = 0.35

    # pricing
    default_aed_to_syp: float = 3700.0
    shipping_standard_fee: float = 0.0
    shipping_express_fee: float = 25.0
    gift_wrapping_fee: float = 15.0
    low_stock_threshold: int = 3


settings = Settings()

# ── payments (config/payments.php) ───────────────────────────────────────────
PAYMENT_METHODS: dict[str, str] = {
    "sham_cash": "شام كاش",
    "al_haram": "الهرم",
    "fouad": "الفؤاد",
    "store_credit": "رصيد المتجر",
}
PAYMENT_METHODS_PAUSED = {"cash_on_delivery": "كاش عند الاستلام"}
PAYMENT_LABELS = {**PAYMENT_METHODS, **PAYMENT_METHODS_PAUSED}
PAYMENT_ICONS = {
    "sham_cash": "/brand/payments/sham-cash.png",
    "al_haram": "/brand/payments/al-haram.png",
    "fouad": "/brand/payments/fouad.png",
    "store_credit": "/brand/payments/store-credit.svg",
    "cash_on_delivery": "/brand/payments/cod.svg",
}
PAYMENT_BRAND = {
    "sham_cash": {"color": "#6B2D8B", "short": "شام"},
    "al_haram": {"color": "#1B7A4E", "short": "هرم"},
    "fouad": {"color": "#1A4F8B", "short": "فؤاد"},
    "store_credit": {"color": "#1c7282", "short": "رصيد"},
    "cash_on_delivery": {"color": "#C27803", "short": "كاش"},
}
PAYMENT_INSTRUCTIONS = {
    "sham_cash": "حوّلي {amount} عبر شام كاش إلى حساب وصلة، ثم أدخلي كود العملية من التطبيق (إلزامي). الطلب يبقى بانتظار تأكيد الدفع من وصلة.",
    "al_haram": "حوّلي {amount} عبر الهرم للحوالات إلى وصلة، ثم ارفعي صورة الوصل أو أدخلي كود التحويل (واحد منهم إلزامي). الطلب يبقى بانتظار تأكيد الدفع من وصلة.",
    "fouad": "حوّلي {amount} عبر الفؤاد للحوالات إلى وصلة، ثم ارفعي صورة الوصل أو أدخلي كود التحويل (واحد منهم إلزامي). الطلب يبقى بانتظار تأكيد الدفع من وصلة.",
    "store_credit": "سيُخصم المبلغ من رصيد حسابك في وصلة فوراً ويبدأ التجهيز.",
    "cash_on_delivery": "الدفع كامل عند التسليم (كاش). فريق وصلة يرتّب معك الموعد. ما في دفع مسبق.",
}
PAYMENT_ACCOUNTS = {
    "sham_cash": "حساب شام كاش لوصلة — يُحدَّث من الإدارة",
    "al_haram": "اسم المستفيد: وصلة — راجع فرع الهرم الأقرب",
    "fouad": "اسم المستفيد: وصلة — راجع فرع الفؤاد الأقرب",
    "store_credit": "يُخصم من رصيد حسابك في وصلة",
    "cash_on_delivery": "الدفع الكامل عند باب المنزل / نقطة الاستلام",
}
PAYMENT_RULES = {
    "sham_cash": {"require": ["transfer_code"], "admin_confirm": True},
    "al_haram": {"require_one_of": ["receipt", "transfer_code"], "admin_confirm": True},
    "fouad": {"require_one_of": ["receipt", "transfer_code"], "admin_confirm": True},
    "store_credit": {"require": [], "admin_confirm": False, "start_preparing": True, "auto_debit": True},
    "cash_on_delivery": {"require": [], "admin_confirm": False, "start_preparing": True},
}
PAYMENT_NO_RECEIPT = ["cash_on_delivery", "store_credit", "sham_cash"]
PAYMENT_AUTO_CONFIRM = ["cash_on_delivery", "store_credit"]


# ── shipping (config/shipping.php) ──────────────────────────────────────────
def shipping_methods() -> dict[str, dict]:
    return {
        "standard": {"label": "شحن عادي", "fee": settings.shipping_standard_fee, "eta": "2–5 أيام"},
        "express": {"label": "توصيل سريع", "fee": settings.shipping_express_fee, "eta": "24–48 ساعة"},
    }


POINTS_TO_SYP = 1

# ── currency (config/currency.php) ──────────────────────────────────────────
CURRENCY_LABELS = {"AED": "د.إ", "SYP": "ل.س"}
DEFAULT_PRODUCT_FEE_AED = 75.0
DEFAULT_ACCESSORY_FEE_AED = 50.0

# ── catalog (config/catalog.php) ────────────────────────────────────────────
CATALOG_COMMON_FILTERS = [
    "price", "brand", "store", "rating", "discount", "availability",
    "color", "size", "gender", "shipping", "fast_delivery",
]
CATALOG_PROFILES = {
    "clothing": {
        "match": ["clothing", "clothes", "apparel", "fashion", "ملابس", "فساتين", "تيشيرت", "قمصان", "بنطلون"],
        "filters": ["size", "color", "material", "fit", "pattern", "length", "type", "occasion"],
    },
    "shoes": {
        "match": ["shoe", "shoes", "sneaker", "أحذية", "حذاء", "كعب"],
        "filters": ["size", "color", "material", "heel_height", "style"],
    },
    "beauty": {
        "match": ["beauty", "makeup", "skincare", "جمال", "مكياج", "عناية"],
        "filters": ["type", "brand", "material"],
    },
    "bags": {"match": ["bag", "bags", "حقيبة", "حقائب"], "filters": ["color", "material", "style", "type"]},
    "default": {"match": [], "filters": ["color", "size", "material", "type", "occasion", "age"]},
}
CATALOG_FILTER_LABELS = {
    "price": "السعر", "color": "اللون", "size": "المقاس", "brand": "البراند", "store": "المتجر",
    "rating": "التقييم", "discount": "الخصم", "availability": "التوفر", "material": "المادة",
    "type": "النوع", "occasion": "المناسبة", "age": "العمر", "gender": "الجنس", "shipping": "الشحن",
    "fast_delivery": "توصيل سريع", "fit": "القصة / Fit", "pattern": "النقشة", "length": "الطول",
    "heel_height": "ارتفاع الكعب", "style": "الأسلوب",
}
CATALOG_SORTS = {
    "newest": "الأحدث", "bestsellers": "الأكثر مبيعاً", "most_viewed": "الأكثر مشاهدة",
    "top_rated": "الأعلى تقييماً", "price_asc": "السعر: من الأقل", "price_desc": "السعر: من الأعلى",
    "discount": "أكبر خصم", "trending": "الرائج",
}
CATALOG_SECTIONS = {
    "all": "كل المنتجات", "new": "المنتجات الجديدة", "bestsellers": "الأكثر مبيعاً",
    "most_viewed": "الأكثر مشاهدة", "top_rated": "الأعلى تقييماً", "offers": "العروض",
    "flash": "Flash Sale", "recommended": "المقترحة",
}
SUGGESTION_PREFIXES = {
    "black": ["Black Dress", "Black Maxi Dress", "Black Evening Dress", "Black Summer Dress"],
    "white": ["White Dress", "White Shirt", "White Sneakers"],
    "red": ["Red Dress", "Red Heels", "Red Bag"],
    "اسود": ["فستان أسود", "فستان أسود طويل", "فستان سهرة أسود"],
    "ابيض": ["فستان أبيض", "قميص أبيض"],
}
SPEC_KEYS = ["material", "type", "occasion", "age", "fit", "pattern", "length", "heel_height", "style"]

# ── express errands (config/express_errand_pricing.php) ─────────────────────
DEFAULT_ERRAND_PRICING = {
    "local_errand": {
        "base_fee_syp": 20000,
        "per_item_syp": 2500,
        "category_fees": {"grocery": 20000, "pharmacy": 25000, "produce": 18000, "household": 22000, "other": 20000},
        "urgent_multiplier": 1.35,
    },
    "same_governorate_fee_syp": 25000,
    "default_inter_governorate_fee_syp": 95000,
    "parcel_sizes": {"small": 35000, "medium": 55000, "large": 90000, "unknown": 60000},
    "carriers": [
        {"key": "wasla", "label": "وصلة — توصيل محلي", "available": True, "fee_markup_syp": 0, "badge": "سريع"},
        {"key": "qadmous", "label": "شحن قدموس", "available": True, "fee_markup_syp": 5000, "badge": "بين المحافظات"},
        {"key": "mufti", "label": "شحن المفتي", "available": True, "fee_markup_syp": 4000, "badge": "بين المحافظات"},
        {"key": "wasla_intergov", "label": "وصلة بين المحافظات", "available": False, "fee_markup_syp": 0, "badge": "قريباً"},
    ],
    "governorate_routes": [
        {"from": "دمشق", "to": "حلب", "fee_syp": 85000, "carrier": "qadmous"},
        {"from": "دمشق", "to": "اللاذقية", "fee_syp": 75000, "carrier": "qadmous"},
        {"from": "دمشق", "to": "حمص", "fee_syp": 55000, "carrier": "mufti"},
        {"from": "حلب", "to": "دمشق", "fee_syp": 85000, "carrier": "qadmous"},
    ],
}

# ── external shopping FX (PricingEngine) ────────────────────────────────────
RATES_TO_AED = {"AED": 1.0, "USD": 3.6725, "EUR": 4.00, "GBP": 4.65, "TRY": 0.11, "CNY": 0.51, "SAR": 0.98}

SYRIA_GOVERNORATES = [
    "دمشق", "ريف دمشق", "حلب", "حمص", "حماة", "اللاذقية", "طرطوس",
    "إدلب", "درعا", "السويداء", "القنيطرة", "دير الزور", "الرقة", "الحسكة",
]

WAREHOUSE = {"lat": 33.5138, "lng": 36.2765, "label": "مستودع وصلة"}
