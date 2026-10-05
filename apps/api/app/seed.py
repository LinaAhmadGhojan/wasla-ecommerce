"""Demo data (idempotent). Run:  python -m app.seed [--reset]

Accounts (password = `password`): admin@wasla.test · customer@wasla.test · seller@wasla.test · driver@wasla.test"""
from __future__ import annotations

import os

import random
import sys
from datetime import timedelta
from pathlib import Path

COVER_FIRST = ("992a7379", "9a315f54")  # 272/green, 273/shmbanyy — full product shots rather than fabric close-ups

from sqlalchemy import select
from sqlalchemy.orm import Session

from . import config
from .config import BASE_DIR
from .db import Base, SessionLocal, engine
from .models import *  # noqa: F403
from .models import (
    Address, Attribute, AttributeValue, Brand, Category, Collection, Coupon, ExpressCategory, ExpressMenuItem, ExpressMenuItemExtra,
    ExpressMenuItemVariant, ExpressStore, ExpressErrandRequest, ExpressReview, ExternalPlatform, Order, OrderItem, Payment, Product,
    ProductImage, ProductQuestion, ProductReview, ProductVariant, PurchaseRequest, PurchaseRequestItem, Role, StoreCreditTransaction,
    User, Vendor, WhatsappBroadcastMessage, WhatsappGroup, Wishlist, WishlistList, utcnow,
)
from .security import hash_password
from .services import delivery as dl
from .services import external as ext
from .services.currency import CurrencyService, set_current_rate
from .services.express import quote_errand
from .services.settings_store import put_json
from .utils import slugify

WEB_PUBLIC = BASE_DIR.parent / "web" / "public"
rng = random.Random(2026)

CATEGORIES = [
    ("نساء", "women", "👗", "أزياء وإكسسوارات نسائية", [
        ("ملابس نسائية", "women-clothing", [("فساتين", "women-clothing-dresses"), ("بلوزات وتوبات", "women-clothing-tops"),
                                             ("بناطيل نسائية", "women-clothing-pants"), ("جينز نسائي", "women-clothing-jeans"),
                                             ("جاكيتات نسائية", "women-clothing-jackets"), ("ملابس نوم", "women-clothing-sleepwear")]),
        ("إكسسوارات نسائية", "women-accessories", [("مجوهرات", "women-accessories-jewelry"), ("ساعات نسائية", "women-accessories-watches"),
                                                    ("أوشحة وشالات", "women-accessories-scarves")])]),
    ("رجال", "men", "👔", "أزياء وإكسسوارات رجالية", [
        ("ملابس رجالية", "men-clothing", [("قمصان", "men-clothing-shirts"), ("تيشيرتات", "men-clothing-tshirts"),
                                           ("بناطيل رجالية", "men-clothing-pants"), ("جينز رجالي", "men-clothing-jeans"),
                                           ("جاكيتات رجالية", "men-clothing-jackets")]),
        ("إكسسوارات رجالية", "men-accessories", [("ساعات رجالية", "men-accessories-watches"), ("أحزمة", "men-accessories-belts"),
                                                  ("محافظ", "men-accessories-wallets")])]),
    ("أحذية", "shoes", "👟", "أحذية رجالية ونسائية", [
        ("أحذية نسائية", "shoes-women", [("سنيكرز نسائي", "shoes-women-sneakers"), ("كعب عالي", "shoes-women-heels"), ("صنادل نسائية", "shoes-women-sandals")]),
        ("أحذية رجالية", "shoes-men", [("سنيكرز رجالي", "shoes-men-sneakers"), ("أحذية رسمية", "shoes-men-formal"), ("صنادل رجالية", "shoes-men-sandals")])]),
    ("حقائب", "bags", "👜", "حقائب نسائية ورجالية", [(None, None, [("حقائب يد", "bags-handbags"), ("حقائب ظهر", "bags-backpacks"), ("حقائب سفر", "bags-travel")])]),
    ("تجميل", "beauty", "💄", "منتجات تجميل وعناية", [(None, None, [("العناية بالبشرة", "beauty-skincare"), ("مكياج", "beauty-makeup"),
                                                                    ("العناية بالشعر", "beauty-haircare"), ("عطور", "beauty-fragrance")])]),
    ("المنزل", "home", "🏠", "مستلزمات وديكورات المنزل", [(None, None, [("ديكور", "home-decor"), ("أدوات مطبخ", "home-kitchen"), ("مفروشات", "home-bedding")])]),
    ("أطفال", "kids", "👶", "ملابس ومستلزمات الأطفال", [("ملابس أطفال", "kids-clothing", [("فساتين بنات", "kids-clothing-dresses")])]),
    ("إلكترونيات", "electronics", "📱", "إلكترونيات وإكسسوارات تقنية", [(None, None, [("جوالات وإكسسوارات", "electronics-mobiles"),
                                                                                       ("صوتيات", "electronics-audio"), ("أجهزة قابلة للارتداء", "electronics-wearables")])]),
]

NAMES = {
    "women-clothing-dresses": ["فستان صيفي منقوش", "فستان سهرة أنيق", "فستان كاجوال قطن", "فستان ماكسي مطبع"],
    "women-clothing-tops": ["بلوزة حرير أنيقة", "قميص نسائي كلاسيك", "كروب توب صيفي"],
    "women-clothing-jeans": ["جينز سكيني نسائي", "جينز واسع الساق"],
    "women-accessories-jewelry": ["طقم مجوهرات فضي", "قلادة ذهبية أنيقة", "أقراط لؤلؤ"],
    "women-accessories-watches": ["ساعة يد نسائية كلاسيك", "ساعة سوار نسائية"],
    "men-clothing-shirts": ["قميص رسمي أبيض", "قميص كاروهات كاجوال", "قميص كتان صيفي"],
    "men-clothing-tshirts": ["تيشيرت قطن أساسي", "تيشيرت بولو", "تيشيرت أوفر سايز"],
    "men-clothing-jeans": ["جينز رجالي كلاسيك", "جينز سليم فيت"],
    "men-accessories-watches": ["ساعة يد رجالية فاخرة", "ساعة رياضية رجالية"],
    "men-accessories-wallets": ["محفظة جلد رجالية", "محفظة بطاقات"],
    "shoes-women-sneakers": ["سنيكرز أبيض كاجوال", "سنيكرز رياضي نسائي"],
    "shoes-women-heels": ["حذاء كعب عالي أسود", "صندل كعب سهرة"],
    "shoes-men-sneakers": ["سنيكرز رجالي رياضي", "سنيكرز جلد رجالي"],
    "shoes-men-formal": ["حذاء رسمي جلد", "حذاء أوكسفورد كلاسيك"],
    "bags-handbags": ["حقيبة يد جلدية", "حقيبة كروس صغيرة", "حقيبة كلاتش سهرة"],
    "bags-backpacks": ["حقيبة ظهر مدرسية", "حقيبة ظهر لابتوب"],
    "beauty-skincare": ["كريم ترطيب الوجه", "سيروم فيتامين سي", "واقي شمس"],
    "beauty-makeup": ["أحمر شفاه مطفي", "ماسكارا تكثيف الرموش"],
    "beauty-fragrance": ["عطر نسائي فاخر", "عطر رجالي كلاسيك"],
    "home-decor": ["شمعة معطرة فاخرة", "مزهرية سيراميك"],
    "home-kitchen": ["طقم أواني طهي", "مجموعة سكاكين مطبخ"],
    "electronics-mobiles": ["شاحن سريع 20 واط", "باور بانك 10000 مللي أمبير"],
    "electronics-audio": ["سماعة بلوتوث لاسلكية", "مكبر صوت بلوتوث محمول"],
    "electronics-wearables": ["ساعة ذكية", "سوار لياقة"],
}

COLOR_AR = {"pink": ("وردي", "#f4a6c0"), "red": ("أحمر", "#c0392b"), "black": ("أسود", "#1f1f1f"), "green": ("أخضر", "#9bc79a"),
            "p": ("أرجواني", "#a98bc9"), "yelloy": ("أصفر", "#f1b92b"), "shmbanyy": ("شمبانيي", "#e8c9a8"), "mush": ("متعدد الألوان", "#c78ab0"),
            "brown": ("بني", "#7a4a2b")}


def get_or_create(db: Session, model, where: dict, defaults: dict | None = None):
    row = db.scalar(select(model).filter_by(**where))
    if row:
        return row, False
    row = model(**where, **(defaults or {}))
    db.add(row)
    db.flush()
    return row, True


def webp_files(rel: str) -> list[str]:
    d = WEB_PUBLIC / rel
    return sorted(f"/{rel}/{f.name}" for f in d.iterdir() if f.suffix == ".webp") if d.is_dir() else []


def seed_core(db: Session) -> dict:
    roles = {n: get_or_create(db, Role, {"name": n}, {"label": lbl})[0] for n, lbl in
             (("customer", "Customer"), ("seller", "Seller"), ("driver", "Driver"), ("admin", "Administrator"))}
    users: dict[str, User] = {}
    for key, name, email, role, phone in (
        ("admin", "إدارة وصلة", "admin@wasla.test", "admin", "+963944000001"), ("customer", "رنا الأحمد", "customer@wasla.test", "customer", "0991234567"),
        ("seller", "زين التاجر", "seller@wasla.test", "seller", "+963944000003"), ("driver", "نورا المندوبة", "driver@wasla.test", "driver", "+963944000004"),
        ("seller2", "مايا شوب", "seller2@wasla.test", "seller", "+963944000005"), ("seller3", "علي مارت", "seller3@wasla.test", "seller", "+963944000006"),
        ("customer2", "ليلى الخطيب", "customer2@wasla.test", "customer", "0955123456"),
    ):
        u, _ = get_or_create(db, User, {"email": email}, dict(name=name, phone=phone, password=hash_password("password"), role_id=roles[role].id,
                                                               is_active=True, email_verified_at=utcnow(), locale="ar", preferred_currency="SYP",
                                                               preferred_channel="both", store_credit_syp=500000 if key == "customer" else 0))
        users[key] = u
    vendors: dict[str, Vendor] = {}
    for slug, name, owner, desc, comm in (
        ("wasla-fashion-hub", "Wasla Fashion Hub", "seller", "أزياء نسائية وإكسسوارات مختارة بعناية — شحن سريع.", 18),
        ("maya-beauty", "Maya Beauty", "seller2", "جمال وعناية بالبشرة بأفضل الأسعار.", 15),
        ("ali-mart", "Ali Mart", "seller3", "مستلزمات يومية وإلكترونيات.", 12),
    ):
        vendors[slug], _ = get_or_create(db, Vendor, {"slug": slug}, dict(owner_id=users[owner].id, store_name=name, description=desc, commission_rate=comm,
                                                                          status="active", is_verified=True, is_open=True, is_featured=slug == "wasla-fashion-hub",
                                                                          contact_phone=users[owner].phone))
    cats: dict[str, Category] = {}
    for name, slug, icon, desc, groups in CATEGORIES:
        top, _ = get_or_create(db, Category, {"slug": slug}, dict(name=name, icon=icon, description=desc, is_active=True))
        cats[slug] = top
        for gname, gslug, leaves in groups:
            parent = top
            if gslug:
                parent, _ = get_or_create(db, Category, {"slug": gslug}, dict(name=gname, parent_id=top.id, is_active=True))
                cats[gslug] = parent
            for lname, lslug in leaves:
                cats[lslug], _ = get_or_create(db, Category, {"slug": lslug}, dict(name=lname, parent_id=parent.id, is_active=True))
    brands: dict[str, Brand] = {}
    for name, desc, logo in (("Nike", "ملابس وأحذية رياضية.", None), ("Adidas", "ملابس رياضية وأسلوب حياة.", None), ("Zara", "أزياء سريعة.", None),
                             ("Samsung", "إلكترونيات وأجهزة ذكية.", None), ("Apple", "إلكترونيات وإكسسوارات.", None), ("L'Oreal Paris", "جمال وعناية.", None),
                             ("SHEIN", "أزياء SHEIN — وسيط شراء عبر وصلة.", None), ("HolaBebe", "ملابس أطفال — HolaBebe.", "/brands/hola-bebe.svg"),
                             ("LuxeNights", "ملابس نوم ساتان فاخرة.", None), ("CottageSlumber", "ملابس نوم أنيقة.", None)):
        brands[name], _ = get_or_create(db, Brand, {"slug": slugify(name)}, dict(name=name, description=desc, logo=logo, is_active=True))
    for name, typ, values in (("Color", "color", ["Black", "White", "Red", "Blue", "Green", "Beige"]), ("Size", "text", ["XS", "S", "M", "L", "XL", "XXL"]),
                              ("Material", "text", ["Cotton", "Polyester", "Leather", "Denim", "Wool", "Satin"])):
        a, _ = get_or_create(db, Attribute, {"slug": slugify(name)}, dict(name=name, type=typ))
        have = {v.value for v in a.values}
        for v in values:
            if v not in have:
                a.values.append(AttributeValue(value=v))
    plats = {}
    for name, typ, comm, markup in (("SHEIN", "fashion", 10, 15), ("Trendyol", "fashion", 10, 15), ("Temu", "general", 10, 15),
                                    ("Noon", "general", 8, 12), ("Amazon", "general", 8, 12)):
        plats[name], _ = get_or_create(db, ExternalPlatform, {"slug": slugify(name)}, dict(
            name=name, type=typ, status="active", currency="AED", country="AE", website={
                "SHEIN": "https://www.shein.com", "Trendyol": "https://www.trendyol.com", "Temu": "https://www.temu.com",
                "Noon": "https://www.noon.com/uae-en", "Amazon": "https://www.amazon.ae"}[name],
            logo=f"/images/platforms/{slugify(name)}.svg", commission_rate=comm, markup_rate=markup, is_active=True))
    if not db.scalar(select(ExchangeRate.id).limit(1)):
        set_current_rate(db, config.settings.default_aed_to_syp, "سعر افتراضي — عدّليه من لوحة الإدارة", 75, 50, users["admin"].id)
    db.commit()
    return {"roles": roles, "users": users, "vendors": vendors, "cats": cats, "brands": brands, "plats": plats}


def add_variants(db: Session, p: Product, colors: list[dict], sizes: list[str], base_price: float, stock: tuple[int, int] = (6, 40)) -> None:
    """colors: [{key,name,hex,images:[paths]}] → ProductImage + ProductVariant rows (colour × size)."""
    sort = 0
    for ci, c in enumerate(colors):
        for ii, path in enumerate(c.get("images", [])):
            db.add(ProductImage(product_id=p.id, color_key=c["key"], color_name=c["name"], path=path, sort_order=ci * 10 + ii,
                                is_primary=(ci == 0 and ii == 0)))
        for si, size in enumerate(sizes):
            key = slugify(size) or "os"
            db.add(ProductVariant(
                product_id=p.id, sku=f"WAS-{p.id}-{c['key']}-{key}".upper(), option_name="اللون / المقاس",
                option_value=f"{c['name']} / {size}", price=round(base_price + si * 0.5, 2), stock_qty=rng.randint(*stock),
                meta={"color_key": c["key"], "color_name": c["name"], "color_hex": c.get("hex"), "size_key": key, "size": size, "images": c.get("images", [])}))
    if colors and colors[0].get("images"):
        p.image = colors[0]["images"][0]
    db.flush()


def seed_products(db: Session, core: dict) -> None:
    if db.scalar(select(Product.id).limit(1)):
        return
    cats, vendors, brands = core["cats"], core["vendors"], core["brands"]
    hub = vendors["wasla-fashion-hub"]
    now = utcnow()

    def real(name, slug_, cat, brand, price, sale, folder, colors, sizes, desc, specs=None, featured=True, sales=0, views=0, days=0, gender="women", pid=None):
        p = Product(vendor_id=hub.id, category_id=cats[cat].id, brand_id=brands[brand].id if brand else None, name=name, slug=slug_, description=desc,
                    price=price, sale_price=sale, is_featured=featured, is_active=True, rating=round(rng.uniform(4.3, 5), 1),
                    total_reviews=rng.randint(8, 64), sales_count=sales, view_count=views, gender=gender, specs=specs,
                    keywords=name, source_platform="shein", fast_delivery=rng.random() > .5, created_at=now - timedelta(days=days))
        db.add(p)
        db.flush()
        cols = []
        for key in colors:
            nm, hx = COLOR_AR.get(key, (key, None))
            imgs = webp_files(f"products/{folder}/{key}")
            # fabric close-ups make poor cover photos → put the full product shot first
            imgs.sort(key=lambda u: 0 if any(h in u for h in COVER_FIRST) else 1)
            cols.append({"key": key, "name": nm, "hex": hx, "images": imgs})
        add_variants(db, p, cols, sizes, price)
        return p

    # 1) Kids dress set — full SHEIN catalog record (10 colours × sizes, size chart, specs)
    cat = ext.shein_products()[0] if ext.shein_products() else None
    if cat:
        p = Product(vendor_id=hub.id, category_id=cats["kids-clothing-dresses"].id, brand_id=brands["HolaBebe"].id, name=cat["name"],
                    slug=f"shein-{cat['goods_id']}", description=cat.get("description"), specs=cat.get("specs"), size_chart=cat.get("size_chart"),
                    price=float(cat["base_price"]), is_featured=True, is_active=True, rating=5, total_reviews=12, gender="kids",
                    source_platform="shein", source_external_id=str(cat["goods_id"]), source_url=cat.get("url"), sales_count=21, view_count=340,
                    keywords="فستان بناتي قبعة SHEIN", created_at=now - timedelta(days=9))
        db.add(p)
        db.flush()
        colors = [{"key": c["key"], "name": c["name"], "hex": c.get("hex"), "images": ext.resolved_images(cat, c)} for c in cat["colors"]]
        sizes = {s["key"]: s["name"] for s in cat["sizes"]}
        sort = 0
        for ci, c in enumerate(colors):
            for ii, path in enumerate(c["images"]):
                db.add(ProductImage(product_id=p.id, color_key=c["key"], color_name=c["name"], path=path, sort_order=ci * 10 + ii,
                                    is_primary=(c["key"] == cat.get("default_color") and ii == 0)))
        for r in ext.expand_skus(cat):
            col = next(c for c in colors if c["key"] == r["color"])
            db.add(ProductVariant(product_id=p.id, sku=r["sku"], option_name="اللون / المقاس", option_value=f"{col['name']} / {sizes.get(r['size'], r['size'])}",
                                  price=r["price"], stock_qty=20, meta={"color_key": col["key"], "color_name": col["name"], "color_hex": col.get("hex"),
                                                                        "size_key": r["size"], "size": sizes.get(r["size"], r["size"]), "images": col["images"]}))
        dc = next((c for c in colors if c["key"] == cat.get("default_color")), colors[0])
        p.image = dc["images"][0] if dc["images"] else None

    SZ = ["S", "M", "L", "XL"]
    real("طقم بيجامة مكون من توب كامي وبنطلون من القماش الأطلسي المطبوع بالزهور", "satin-cami-floral-set", "women-clothing-sleepwear", None, 23, None,
         "270", ["pink", "red"], SZ, "طقم بيجامة ساتان ناعم: توب كامي مع بنطلون طويل مطبوع بالزهور. خامة مريحة وانسيابية للصيف والربيع.",
         [{"label": "المادة", "value": "ساتان اصطناعي"}, {"label": "النمط", "value": "زهور"}], sales=34, views=410, days=12)
    real("LuxeNights طقم بيجامة من الحرير الصناعي بلون موحد مع ياقة وقمة بأكمام قصيرة وبنطلون طويل مزين بالزهور الأنيقة", "luxenights-collar-set", "women-clothing-sleepwear",
         "LuxeNights", 34, 29, "271", ["black", "red"], ["S", "M", "L", "XL", "XXL"],
         "طقم بيجامة فاخر بياقة وأزرار: قميص بأكمام قصيرة وبنطلون طويل مزين بالزهور.", [{"label": "المادة", "value": "حرير صناعي"}], sales=48, views=602, days=7)
    real("CottageSlumber طقم بيجامة نسائي من الحرير الاصطناعي بلون موحد مع ملابس علوية كاميسول وبنطلون طويل مطبوع", "cottageslumber-cami-set", "women-clothing-sleepwear",
         "CottageSlumber", 20, None, "272", ["green", "p", "yelloy"], SZ, "كاميسول ساتان مع بنطلون طويل مطبوع بنقشة زهور ناعمة.", sales=27, views=290, days=6)
    real("LuxeNights طقم بيجامة للنساء مكون من 3 قطع: توب كامي مطبوع بزهور وردية، وشورت وبنطلون", "luxenights-3pc-set", "women-clothing-sleepwear",
         "LuxeNights", 46.5, 41, "273", ["pink", "shmbanyy"], SZ, "ثلاث قطع: كاميسول وشورت وبنطلون — أناقة وراحة بين البيت والسفر.", sales=19, views=250, days=4)
    real("حقيبة كتف مغناطيسية مزينة بنقشة زهرية متباينة للنساء، حقيبة كتف بسيطة وقابلة للحمل، مناسبة للاستخدام اليومي للسيدات، حقيبة يد أنيقة بنقشة زهرية", "floral-magnetic-shoulder-bag",
         "bags-handbags", None, 19, None, "274", ["mush", "red"], ["مقاس واحد"], "حقيبة كتف بإغلاق مغناطيسي ونقشة زهرية، خفيفة وعملية للاستخدام اليومي.",
         [{"label": "الإغلاق", "value": "مغناطيسي"}, {"label": "النمط", "value": "زهري"}], sales=31, views=380, days=3)
    real("حقيبة كتف نسائية أنيقة ومتعددة الاستخدامات مطبوعة بالكامل بالدانتيل والفيونكة، مناسبة للتسوق والمحافظ والطالبات الجامعيات والموظفات. مناسبة للمكاتب والجامعات والعمل والتنقل والأنشطة الخارجية والسفر والخروجات",
         "lace-bow-bag", "bags-handbags", None, 26.5, None, "275", ["brown"], ["مقاس واحد"], "حقيبة أنيقة بتفاصيل الدانتيل والفيونكة، تتسع لكل أغراضك اليومية.",
         [{"label": "اللون", "value": "بني"}], sales=22, views=300, days=2)

    # 2) Demo catalogue (generated illustrations)
    from .seed_catalog import seed_real_catalogue
    seed_real_catalogue(db, cats, vendors, brands, rng)  # ~184 products with real photos (+ clones with WASLA_SEED_EXTRA=N)
    if not os.environ.get("WASLA_SEED_PLACEHOLDER_PRODUCTS"):
        db.commit()
        return  # generated filler catalogue (illustrations) is opt-in: WASLA_SEED_PLACEHOLDER_PRODUCTS=1
    palette = [("black", "أسود", "#1f1f1f"), ("white", "أبيض", "#f4f4f4"), ("beige", "بيج", "#d9c4a3"), ("navy", "كحلي", "#1d2f55"), ("red", "أحمر", "#c0392b")]
    seller_cycle = [vendors["wasla-fashion-hub"], vendors["maya-beauty"], vendors["ali-mart"]]
    n = 0
    for slug_, names in NAMES.items():
        cat = cats[slug_]
        top = slug_.split("-")[0]
        kind = {"women": "women", "men": "men", "shoes": "shoes", "bags": "bags", "beauty": "beauty", "home": "home", "electronics": "electronics"}.get(top, "product")
        vend = vendors["maya-beauty"] if top == "beauty" else vendors["ali-mart"] if top in ("electronics", "home") else seller_cycle[n % 2]
        for nm in names:
            n += 1
            price = round(rng.uniform(9, 140), 2)
            sale = round(price * rng.uniform(.6, .85), 2) if rng.random() < .35 else None
            gender = {"women": "women", "men": "men"}.get(top) if top in ("women", "men") else ("women" if slug_.startswith(("shoes-women", "bags", "beauty")) else "unisex")
            p = Product(vendor_id=vend.id, category_id=cat.id, brand_id=rng.choice(list(brands.values())[:6]).id if rng.random() < .6 else None,
                        name=nm, slug=f"wasla-product-{n}", description=f"{nm} — {cat.name} من وصلة. جودة عالية وتوصيل سريع داخل سوريا.", price=price,
                        sale_price=sale, is_featured=n <= 10, is_active=True, rating=round(rng.uniform(3.6, 5), 1), total_reviews=rng.randint(3, 120),
                        view_count=rng.randint(10, 900), sales_count=rng.randint(0, 80), gender=gender, fast_delivery=rng.random() < .3,
                        is_flash_sale=n % 11 == 0, flash_ends_at=now + timedelta(days=3) if n % 11 == 0 else None,
                        keywords=f"{nm} {cat.name}", created_at=now - timedelta(days=rng.randint(1, 60)),
                        specs={"material": rng.choice(["قطن", "بوليستر", "جلد صناعي", "ساتان"]), "occasion": rng.choice(["يومي", "سهرة", "عمل"])})
            db.add(p)
            db.flush()
            sizes = (["S", "M", "L", "XL"] if "clothing" in slug_ else ["38", "39", "40", "41", "42"] if slug_.startswith("shoes") else ["مقاس واحد"])
            cols = [{"key": k, "name": nm_, "hex": hx, "images": [f"/api/placeholder/{kind}/{slugify(nm)}-{k}.svg"]} for k, nm_, hx in palette[: rng.randint(1, 3)]]
            add_variants(db, p, cols, sizes, price)
    db.commit()


def seed_commerce(db: Session, core: dict) -> None:
    if db.scalar(select(Coupon.id).limit(1)):
        return
    db.add_all([
        Coupon(code="WASLA10", name="خصم وصلة 10%", type="percent", value=10, min_subtotal=10, max_discount=50, is_active=True),
        Coupon(code="WELCOME5", name="هدية ترحيب 5 د.إ", type="fixed", value=5, min_subtotal=15, is_active=True),
    ])
    prods = list(db.scalars(select(Product).where(Product.is_active.is_(True)).order_by(Product.id)))
    sleep = [p for p in prods if p.slug in ("satin-cami-floral-set", "luxenights-collar-set", "cottageslumber-cami-set", "luxenights-3pc-set")]
    db.add(Collection(name="ملابس النوم", slug="sleepwear", description="أطقم بيجامة ساتان بأناقة", is_active=True, sort_order=1, products=sleep))
    db.add(Collection(name="حقائب اليوم", slug="daily-bags", description="حقائب كتف عملية", is_active=True, sort_order=2,
                      products=[p for p in prods if p.slug in ("floral-magnetic-shoulder-bag", "lace-bow-bag")]))
    db.add(WhatsappGroup(name="مجموعة وصلة", invite_link=None, admin_phone="963958443182", is_default=True, is_active=True))
    for i, (title, cat, body) in enumerate((
        ("فتح الطلبية — استقبال طلبات", "orders_open", "📦 *فتحنا الطلبية!*\nعم نستقبل طلباتكم اليوم 🛍️\nاكتبوا: اسم المنتج + المقاس + اللون\n⏰ الطلبية بتضل مفتوحة لآخر اليوم"),
        ("إغلاق الطلبية — اليوم", "orders_closed", "🔒 *منسكر الطلبية لليوم*\nشكراً للجميع على ثقتكم 🙏\nبكرا منفتح طلبية جديدة إن شاء الله 🌙"),
        ("تحديث الشحن والتوصيل", "shipping", "🚚 *تحديث الشحن*\nعم نتابع الشحنات ومنرسل أرقام التتبع 📍\n{store} — {date}"),
        ("ترحيب بالأعضاء الجدد", "welcome", "👋 *أهلاً فيكن بـ {group_name}!*\nهون مننشر أحدث المنتجات والعروض 🛍️\nفريق {store} معكن 💚"),
    )):
        db.add(WhatsappBroadcastMessage(title=title, category=cat, body=body, sort_order=(i + 1) * 10, is_active=True))
    put_json(db, "store", {"store_name": "وصلة", "whatsapp_support": "963958443182", "allow_guest_cart": True, "show_prices_in_syp": True,
                           "home_section_limit": 8, "review_reward_text_syp": 500, "review_reward_photo_syp": 1000,
                           "return_days_default": 7, "exchange_days_default": 7})
    db.commit()


def seed_express(db: Session) -> None:
    if db.scalar(select(ExpressStore.id).limit(1)):
        return
    cats = {}
    for slug_, name, icon, so in (("restaurants", "مطاعم", "🍽️", 1), ("bakery", "مخابز", "🥐", 2), ("drinks", "مشروبات", "🥤", 3), ("grocery", "بقالة", "🛒", 4)):
        c = ExpressCategory(name=name, slug=slug_, icon=icon, sort_order=so, is_active=True)
        db.add(c)
        db.flush()
        cats[slug_] = c
    stores = {}
    for slug_, name, cuisine, cat, img, emin, emax, rating, reviews, area in (
        ("al-sham", "مطعم الشام الأصيل", "شامي", "restaurants", "store-sham", 25, 35, 4.8, 124, "دمشق — المزة"),
        ("al-nada-bakery", "مخبز الندى", "مخبوزات", "bakery", "store-bakery", 15, 25, 5.0, 86, "دمشق — الشعلان"),
        ("neighborhood-market", "سوبر ماركت الحي", "بقالة", "grocery", "store-market", 20, 30, 4.6, 58, "دمشق — أبو رمانة"),
        ("fresh-juice", "عصائر فريش", "مشروبات", "drinks", "store-juice", 15, 20, 4.9, 97, "دمشق — المالكي"),
        ("pizza-roma", "بيتزا روما", "إيطالي", "restaurants", "store-pizza", 30, 40, 4.5, 73, "دمشق — كفرسوسة"),
    ):
        s = ExpressStore(express_category_id=cats[cat].id, store_name=name, slug=slug_, cuisine=cuisine, banner=f"images/express/{img}.webp",
                         logo=f"images/express/{img}.webp", eta_min_minutes=emin, eta_max_minutes=emax, rating=rating, total_reviews=reviews,
                         delivery_fee_syp=5000, commission_rate=15, status="active", is_featured=True, is_verified=True, is_open=True, area=area,
                         description=f"{name} — {cuisine}. نوصّل لباب بيتك بأسرع وقت.")
        db.add(s)
        db.flush()
        stores[slug_] = s
    ITEMS = [
        ("شاورما دجاج", "al-sham", "restaurants", 52000, 45000, 30, True, "shawarma", 4.8, "ساندويش", "شاورما دجاج طازجة مع ثوم ومخلل.", "ثوم + مخلل + بطاطا", "دجاج، خبز عربي، ثوم، مخلل",
         [("ساندويش عادي", "ساندويش", 45000, None, True), ("وجبة كبيرة", "وجبة", 65000, 58000, False)],
         [("التوابل", "عادي", 0, True), ("التوابل", "حار", 0, False), ("إضافات", "جبنة", 5000, False)]),
        ("دجاج مشوي", "al-sham", "restaurants", 68000, None, 35, False, "grill", 4.7, "نصف فروج", "دجاج مشوي على الفحم بتتبيلة شامية.", "ثوم + بطاطا + سلطة", "دجاج، بهارات شامية، زيت زيتون",
         [("نصف فروج", "نصف", 68000, None, True), ("فروج كامل", "كامل", 125000, None, False), ("كيلو مشوي", "كيلو", 95000, None, False)],
         [("التوابل", "عادي", 0, True), ("التوابل", "حار", 0, False), ("إضافات", "ثوم إضافي", 3000, False), ("إضافات", "بطاطا إضافية", 7000, False)]),
        ("فتة حمص", "al-sham", "restaurants", 38000, None, 30, False, "shawarma", 4.6, "صحن", "فتة حمص بالزبدة والصنوبر.", "خبز محمص + لبن", "حمص، لبن، صنوبر، زبدة",
         [("صحن", "صحن", 38000, None, True), ("صحن عائلي", "عائلي", 72000, None, False)], []),
        ("بيتزا مارغريتا", "pizza-roma", "restaurants", 62000, 55000, 35, True, "pizza", 4.5, "وسط", "بيتزا إيطالية بجبنة موزاريلا وصلصة طماطم.", "قطع جاهزة للتقديم", "عجينة، طماطم، موزاريلا، ريحان",
         [("صغير", "صغير", 42000, None, False), ("وسط", "وسط", 55000, None, True), ("كبير", "كبير", 78000, 70000, False)],
         [("الحواف", "عادي", 0, True), ("الحواف", "جبنة", 8000, False)]),
        ("بيتزا بيبروني", "pizza-roma", "restaurants", 72000, None, 38, False, "pizza", 4.4, "وسط", "بيتزا بالبيبروني الحار والجبنة.", "قطع جاهزة", "عجينة، بيبروني، موزاريلا",
         [("وسط", "وسط", 72000, None, True), ("كبير", "كبير", 95000, None, False)], []),
        ("مناقيش زعتر", "al-nada-bakery", "bakery", 12000, None, 20, False, "manakish", 4.7, "حبة", "مناقيش زعتر طازجة من الفرن.", "حارّة من الفرن", "عجينة، زعتر، زيت زيتون",
         [("حبة", "حبة", 12000, None, True), ("نصف درزن", "6 حبات", 65000, None, False)], []),
        ("كنافة", "al-nada-bakery", "bakery", 32000, 28000, 25, True, "kunafa", 4.8, "حصة", "كنافة نابلسية بالجبنة والقطر.", "مع قطر جانب", "كنافة، جبنة، قطر، فستق",
         [("حصة فردية", "حصة", 28000, None, True), ("صينية صغيرة", "صينية", 95000, None, False)], []),
        ("عصير ليمون ونعنع", "fresh-juice", "drinks", 10000, None, 18, False, "juice", 4.9, "كأس", "عصير ليمون طازج مع نعنع وثلج.", "بارد فوراً", "ليمون، نعنع، سكر، ثلج",
         [("كأس", "كأس", 10000, None, True), ("ليتر", "ليتر", 28000, None, False)], [("السكر", "عادي", 0, True), ("السكر", "بدون سكر", 0, False)]),
        ("سلة خضار طازجة", "neighborhood-market", "grocery", 45000, None, 25, False, "juice", 4.6, "سلة", "خضار موسمية مختارة طازجة.", "تُغلّف بعناية", "خيار، بندورة، خس، بقدونس",
         [("سلة صغيرة", "صغيرة", 45000, None, True), ("سلة كبيرة", "كبيرة", 80000, 72000, False)], []),
    ]
    for i, (name, store, cat, price, sale, eta, offer, img, rating, unit, desc, serving, ingr, variants, extras) in enumerate(ITEMS):
        it = ExpressMenuItem(express_store_id=stores[store].id, express_category_id=cats[cat].id, name=name, slug=f"{slugify(name)}-{store}", description=desc,
                             unit_label=unit, serving_note=serving, ingredients=ingr, image=f"images/express/{img}.webp", price_syp=price, sale_price_syp=sale,
                             eta_min_minutes=eta, is_offer=offer, is_featured=i < 4, is_active=True, sort_order=i, rating=rating, total_reviews=rng.randint(8, 40))
        db.add(it)
        db.flush()
        for vi, (lbl, ul, pr, sp, df) in enumerate(variants):
            db.add(ExpressMenuItemVariant(express_menu_item_id=it.id, label=lbl, unit_label=ul, price_syp=pr, sale_price_syp=sp, is_default=df, is_active=True, sort_order=vi))
        for ei, (g, lbl, delta, df) in enumerate(extras):
            db.add(ExpressMenuItemExtra(express_menu_item_id=it.id, group_name=g, label=lbl, price_delta_syp=delta, is_default=df, is_active=True, sort_order=ei))
    db.commit()


def seed_demo_orders(db: Session, core: dict) -> None:
    if db.scalar(select(Order.id).limit(1)):
        return
    cust, driver, admin = core["users"]["customer"], core["users"]["driver"], core["users"]["admin"]
    hub = core["vendors"]["wasla-fashion-hub"]
    addr = Address(user_id=cust.id, label="البيت — دمشق", label_type="home", recipient_name=cust.name, phone="0991234567", country="سوريا", city="دمشق",
                   state="المزة", postal_code="-", street_address="شارع بغداد، بناء 12، طابق 3", courier_notes="الجرس معطّل — اتصلي عند الوصول",
                   latitude=33.5220, longitude=36.2915, is_default=True)
    db.add(addr)
    db.flush()
    prods = list(db.scalars(select(Product).where(Product.slug.in_(["luxenights-collar-set", "floral-magnetic-shoulder-bag", "cottageslumber-cami-set", "shein-65524961"]))))
    cur = CurrencyService(db)
    geo = {"origin": {"lat": 33.5138, "lng": 36.2765, "label": "مستودع وصلة — دمشق"}, "destination": {"lat": 33.5220, "lng": 36.2915, "label": "دمشق · المزة"},
           "driver": {"lat": 33.5185, "lng": 36.2840, "label": "المندوب"}}
    d = dl.DeliveryService(db)

    def make(status: str, items: list[tuple[Product, int]], hours_ago: int, method: str, pay_status: str, **extra) -> Order:
        lines = []
        for p, q in items:
            v = next((x for x in p.variants if x.stock_qty > 0), p.variants[0] if p.variants else None)
            unit = float(v.price if v else p.price)
            lines.append((p, v, q, unit))
        sub = sum(u * q for _, _, q, u in lines)
        ship = 25.0 if method == "express" else 0.0
        o = Order(user_id=cust.id, vendor_id=hub.id, source_type="local", status=status, subtotal=sub, shipping_cost=ship, discount_amount=0, total=sub + ship,
                  shipping_address_id=addr.id, shipping_method=method, placed_at=utcnow() - timedelta(hours=hours_ago), delivery_geo=geo,
                  tracking_number=f"WAS{random.randint(100000, 999999)}DEMO", **extra)
        db.add(o)
        db.flush()
        for p, v, q, unit in lines:
            db.add(OrderItem(order_id=o.id, source_type="local", product_id=p.id, product_variant_id=v.id if v else None, product_name=p.name,
                             quantity=q, unit_price=unit, line_total=unit * q, meta={"image": p.image}))
        db.add(Payment(order_id=o.id, payment_method="cash_on_delivery" if pay_status == "paid" else "sham_cash", amount=sub, status=pay_status,
                       paid_at=utcnow() if pay_status == "paid" else None, transaction_id=None if pay_status == "paid" else "SC-884201"))
        db.flush()
        db.refresh(o)
        d.ensure_initial_event(o)
        return o

    if len(prods) >= 3:
        o1 = make("preparing", [(prods[0], 1)], 3, "express", "paid")
        d.add_logistics_note(o1, "local_warehouse")
        d.add_logistics_note(o1, "packing")
        o2 = make("out_for_delivery", [(prods[1], 2)], 5, "express", "paid", driver_id=driver.id, delivery_otp="482916", assigned_at=utcnow() - timedelta(hours=2),
                  out_for_delivery_at=utcnow() - timedelta(minutes=25))
        for k in ("local_warehouse", "packing", "hub", "out_with_driver"):
            d.add_logistics_note(o2, k)
        o3 = make("pending", [(prods[2], 1)], 1, "standard", "pending")
        o4 = make("delivered", [(prods[0], 1), (prods[2], 1)], 24 * 3, "standard", "paid", delivered_at=utcnow() - timedelta(days=2), delivery_otp_verified_at=utcnow() - timedelta(days=2))
        d.record(o4, "delivered", "مستلم", admin, {"customer_visible": True}, "تم التسليم بنجاح")
    # an external request awaiting the customer's approval
    pr = PurchaseRequest(customer_id=cust.id, platform_id=core["plats"]["SHEIN"].id, url="https://ar.shein.com/Floral-Midi-Dress-p-1234567.html", status="quoted",
                         customer_notes="المقاس M — اللون أزرق", estimated_price=79, final_price=88, estimated_price_syp=cur.aed_to_syp(79), final_price_syp=cur.aed_to_syp(88),
                         exchange_rate=cur.rate, quoted_at=utcnow() - timedelta(hours=4))
    db.add(pr)
    db.flush()
    db.add(PurchaseRequestItem(purchase_request_id=pr.id, product_name="Floral Midi Dress", variant_data={"size": "M", "color": "أزرق"}, quantity=1,
                               source_price=79, service_fee=5, shipping_fee=4, final_price=88, final_price_syp=cur.aed_to_syp(88)))
    q = quote_errand(db, {"service_type": "local_errand", "category": "grocery", "items_count": 2, "urgency": "normal"})
    db.add(ExpressErrandRequest(user_id=cust.id, reference=f"MSH-{utcnow():%y%m%d}-DEMO1", service_type="local_errand", category="grocery",
                                items=[{"name": "موز", "qty": "1 كيلو"}, {"name": "خبز", "qty": "2"}], store_preference="any",
                                delivery_address="[دمشق] المزة — شارع بغداد", destination_governorate="دمشق", contact_phone="0991234567",
                                quote_total_syp=q["total_syp"], quote_breakdown=q, shipping_carrier="wasla", quote_confirmed_at=utcnow(), status="accepted"))
    q2 = quote_errand(db, {"service_type": "parcel_receive", "origin_governorate": "حلب", "destination_governorate": "دمشق", "parcel_size": "medium", "shipping_carrier": "qadmous"})
    db.add(ExpressErrandRequest(user_id=cust.id, reference=f"RCV-{utcnow():%y%m%d}-DEMO2", service_type="parcel_receive", items=[], store_preference="any",
                                origin_governorate="حلب", origin_details="عند أخي — حي السفير", destination_governorate="دمشق", parcel_description="صندوق صغير — ملابس",
                                parcel_size="medium", delivery_address="[دمشق] المزة", contact_phone="0991234567", quote_total_syp=q2["total_syp"], quote_breakdown=q2,
                                shipping_carrier="qadmous", quote_confirmed_at=utcnow(), status="pending"))
    # wishlist default list
    wl = WishlistList(user_id=cust.id, name="مفضلتي", slug="default", is_default=True, sort_order=0)
    db.add(wl)
    db.flush()
    for p in prods[:2]:
        db.add(Wishlist(user_id=cust.id, list_id=wl.id, product_id=p.id))
    db.add(StoreCreditTransaction(user_id=cust.id, amount_syp=500000, type="manual_top_up", notes="رصيد ترحيبي", created_by=admin.id))
    if prods:
        db.add(ProductQuestion(product_id=prods[0].id, user_id=cust.id, question="هل القماش ناعم ولا يلتصق بالجسم؟",
                               answer="القماش ساتان ناعم وانسيابي ولا يلتصق، مناسب للصيف.", answered_by=admin.id, answered_at=utcnow(), is_public=True))
    db.commit()


def run(reset: bool = False) -> None:
    if reset:
        Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    with SessionLocal() as db:
        core = seed_core(db)
        seed_products(db, core)
        seed_commerce(db, core)
        seed_express(db)
        seed_demo_orders(db, core)
    print("seeded OK - admin@wasla.test / password")


if __name__ == "__main__":
    run(reset="--reset" in sys.argv)
