"""Large demo catalogue with real product photos (184 products from the public DummyJSON test catalogue,
photos stored locally under apps/web/public/products/dj/<id>/N.webp — transparent cut-outs, no people).

`WASLA_SEED_EXTRA=N` additionally clones products (new slug/price/name suffix, same photos) until the catalogue has N products —
handy for load-testing the listing, filters and search with 1000+ rows."""
from __future__ import annotations

import json
import os
import random
from datetime import timedelta
from pathlib import Path

from sqlalchemy import select

from .models import Category, Product, ProductImage, ProductVariant, Vendor, utcnow
from .utils import slugify

DATA = Path(__file__).parent / "data" / "dummyjson" / "catalogue.json"

# dj category → (our leaf slug, Arabic noun, sizes)
ADULT = ["S", "M", "L", "XL", "XXL"]
KIDS = ["2-3Y", "3-4Y", "4-5Y", "5-6Y"]
MAP = {
    "beauty": ("beauty-makeup", "مكياج", None), "fragrances": ("beauty-fragrance", "عطر", None), "skin-care": ("beauty-skincare", "عناية بالبشرة", None),
    "mens-shirts": ("men-clothing-shirts", "قميص رجالي", ADULT), "mens-shoes": ("shoes-men-sneakers", "حذاء رجالي", ["40", "41", "42", "43", "44", "45"]),
    "mens-watches": ("men-accessories-watches", "ساعة رجالية", None), "womens-watches": ("women-accessories-watches", "ساعة نسائية", None),
    "womens-jewellery": ("women-accessories-jewelry", "أقراط", None), "womens-bags": ("bags-handbags", "حقيبة نسائية", None),
    "womens-dresses": ("women-clothing-dresses", "فستان", ["XS", "S", "M", "L", "XL"]), "womens-shoes": ("shoes-women-heels", "حذاء نسائي", ["36", "37", "38", "39", "40", "41"]),
    "tops": ("kids-clothing-dresses", "فستان بناتي", KIDS), "sunglasses": ("accessories-sunglasses", "نظارة شمسية", None),
    "furniture": ("home-furniture", "أثاث", None), "home-decoration": ("home-decor", "ديكور", None), "kitchen-accessories": ("home-kitchen", "أدوات مطبخ", None),
    "groceries": ("grocery-fresh", "بقالة", None), "sports-accessories": ("sports-gear", "رياضة", None),
    "smartphones": ("electronics-mobiles", "جوال", None), "mobile-accessories": ("electronics-audio", "إكسسوار إلكتروني", None),
    "laptops": ("electronics-computers", "لابتوب", None), "tablets": ("electronics-computers", "تابلت", None),
}
NEW_CATS = [  # (parent slug, name, slug, icon)
    ("women-accessories", "نظارات شمسية", "accessories-sunglasses", None), ("home", "أثاث", "home-furniture", None),
    ("electronics", "كمبيوترات وتابلت", "electronics-computers", None),
    (None, "بقالة", "grocery", "🥑"), ("grocery", "مواد غذائية", "grocery-fresh", None),
    (None, "رياضة", "sports", "⚽"), ("sports", "معدات رياضية", "sports-gear", None),
]
VENDOR = {"beauty": "maya-beauty", "fragrances": "maya-beauty", "skin-care": "maya-beauty", "groceries": "ali-mart", "furniture": "ali-mart",
          "home-decoration": "ali-mart", "kitchen-accessories": "ali-mart", "sports-accessories": "ali-mart", "smartphones": "ali-mart",
          "mobile-accessories": "ali-mart", "laptops": "ali-mart", "tablets": "ali-mart"}

AR = {
    1: "ماسكارا Essence لاش برنسس", 2: "باليت ظلال عيون مع مرآة", 3: "بودرة مضغوطة", 4: "أحمر شفاه أحمر", 5: "طلاء أظافر أحمر",
    6: "عطر Calvin Klein CK One", 7: "عطر Chanel Coco Noir", 8: "عطر Dior J'adore", 9: "عطر Dolce Shine", 10: "عطر Gucci Bloom",
    11: "سرير Annibale Colombo", 12: "كنبة Annibale Colombo", 13: "طاولة جانبية خشب الكرز", 14: "كرسي اجتماعات Knoll", 15: "مغسلة حمام خشبية مع مرآة",
    16: "تفاح طازج", 17: "ستيك لحم بقري", 18: "طعام قطط", 19: "لحم دجاج", 20: "زيت طبخ", 21: "خيار", 22: "طعام كلاب", 23: "بيض", 24: "ستيك سمك",
    25: "فليفلة خضراء", 26: "فلفل أخضر حار", 27: "عسل طبيعي", 28: "بوظة", 29: "عصير", 30: "كيوي", 31: "ليمون", 32: "حليب", 33: "توت", 34: "قهوة نسكافيه",
    35: "بطاطا", 36: "بروتين باودر", 37: "بصل أحمر", 38: "أرز", 39: "مشروبات غازية", 40: "فراولة", 41: "علبة محارم", 42: "مياه شرب",
    43: "أرجوحة ديكور", 44: "إطار صور شجرة العائلة", 45: "نبتة زينة للمنزل", 46: "أصيص نباتات", 47: "مصباح طاولة",
    48: "ملعقة تقليب من الخيزران", 49: "كوب ألمنيوم أسود", 50: "خفاقة سوداء", 51: "خلاط بعلبة", 52: "مقلاة ووك من الفولاذ", 53: "لوح تقطيع",
    54: "عصارة حمضيات صفراء", 55: "قطّاعة بيض", 56: "موقد كهربائي", 57: "مصفاة ناعمة", 58: "شوكة", 59: "كأس زجاج", 60: "مبشرة سوداء", 61: "خلاط يدوي",
    62: "قالب مكعبات ثلج", 63: "منخل مطبخ", 64: "سكين", 65: "علبة غداء", 66: "فرن ميكروويف", 67: "حامل أكواب", 68: "طاسة", 69: "صحن", 70: "ملقط أحمر",
    71: "طنجرة فضية بغطاء زجاجي", 72: "مغرفة مثقبة", 73: "رف بهارات", 74: "ملعقة", 75: "صينية", 76: "شوبك خشبي", 77: "مقشرة صفراء",
    78: "لابتوب Apple MacBook Pro 14 إنش", 79: "لابتوب Asus Zenbook Pro بشاشتين", 80: "لابتوب Huawei Matebook X Pro", 81: "لابتوب Lenovo Yoga 920", 82: "لابتوب DELL XPS 13",
    83: "قميص كاروهات أزرق وأسود", 84: "تيشيرت Gigabyte Aorus", 85: "قميص كاروهات رجالي", 86: "قميص رجالي كم قصير", 87: "قميص كاروهات",
    88: "حذاء Nike Air Jordan 1 أحمر وأسود", 89: "حذاء Nike بيسبول", 90: "حذاء Puma Future Rider", 91: "سنيكرز رياضي أوف وايت وأحمر", 92: "سنيكرز رياضي أبيض وأحمر",
    93: "ساعة بسوار جلد بني", 94: "ساعة Longines Master Collection", 95: "ساعة Rolex Cellini بميناء أسود", 96: "ساعة Rolex Cellini Moonphase", 97: "ساعة Rolex Datejust", 98: "ساعة Rolex Submariner",
    99: "سماعة ذكية Amazon Echo Plus", 100: "سماعات Apple AirPods", 101: "سماعات Apple AirPods Max فضي", 102: "شاحن لاسلكي Apple AirPower", 103: "مكبر Apple HomePod Mini",
    104: "شاحن Apple iPhone", 105: "بطارية Apple MagSafe", 106: "ساعة Apple Watch Series 4 ذهبي", 107: "سماعات Beats Flex لاسلكية", 108: "جراب iPhone 12 سيليكون MagSafe",
    109: "حامل مونوبود", 110: "مصباح سيلفي للآيفون", 111: "عصا سيلفي مونوبود", 112: "حامل كاميرا استوديو للتلفاز",
    118: "صابون سائل للأيدي Attitude", 119: "غسول جسم Olay بزبدة الشيا", 120: "لوشن Vaseline للرجال للوجه والجسم",
    121: "جوال iPhone 5s", 122: "جوال iPhone 6", 123: "جوال iPhone 13 Pro", 124: "جوال iPhone X", 125: "جوال Oppo A57", 126: "جوال Oppo F19 Pro Plus", 127: "جوال Oppo K1",
    128: "جوال Realme C35", 129: "جوال Realme X", 130: "جوال Realme XT", 131: "جوال Samsung Galaxy S7", 132: "جوال Samsung Galaxy S8", 133: "جوال Samsung Galaxy S10",
    134: "جوال Vivo S1", 135: "جوال Vivo V9", 136: "جوال Vivo X21",
    137: "كرة قدم أمريكي", 138: "كرة بيسبول", 139: "قفاز بيسبول", 140: "كرة سلة", 141: "حلقة كرة سلة", 142: "كرة كريكت", 143: "مضرب كريكت", 144: "خوذة كريكت",
    145: "مرمى كريكت", 146: "كرة ريشة", 147: "كرة قدم", 148: "كرة غولف", 149: "عصا غولف حديد", 150: "مضرب بيسبول معدني", 151: "كرة تنس", 152: "مضرب تنس", 153: "كرة طائرة",
    154: "نظارة شمسية سوداء", 155: "نظارة شمسية كلاسيك", 156: "نظارة أخضر وأسود", 157: "نظارة حفلات", 158: "نظارة شمسية",
    159: "آيباد ميني 2021", 160: "تابلت Samsung Galaxy Tab S8 Plus", 161: "تابلت Samsung Galaxy أبيض",
    162: "فستان بناتي أزرق", 163: "فستان صيفي للبنات", 164: "فستان رمادي", 165: "فستان قصير بناتي", 166: "فستان تارتان",
    172: "حقيبة يد زرقاء نسائية", 173: "حقيبة جلد نسائية Heshe", 174: "حقيبة Prada نسائية", 175: "حقيبة ظهر جلد صناعي أبيض", 176: "حقيبة يد سوداء نسائية",
    177: "فستان سهرة أسود", 178: "كورسيه جلد مع تنورة", 179: "كورسيه مع تنورة سوداء", 180: "فستان منقط", 181: "بدلة Marni أحمر وأسود",
    182: "أقراط كريستال أخضر", 183: "أقراط بيضاوية خضراء", 184: "أقراط استوائية",
    185: "شبشب أسود وبني", 186: "حذاء كعب Calvin Klein", 187: "حذاء ذهبي نسائي", 188: "حذاء Pampi", 189: "حذاء أحمر",
    190: "ساعة IWC Ingenieur ستانلس", 191: "ساعة Rolex Cellini Moonphase نسائية", 192: "ساعة Rolex Datejust نسائية", 193: "ساعة ذهبية نسائية", 194: "ساعة يد نسائية",
}


def _ensure_categories(db, cats: dict) -> None:
    for parent_slug, name, slug, icon in NEW_CATS:
        if slug in cats:
            continue
        c = db.scalar(select(Category).where(Category.slug == slug))
        if not c:
            parent = cats.get(parent_slug) if parent_slug else None
            c = Category(name=name, slug=slug, icon=icon, parent_id=parent.id if parent else None, is_active=True)
            db.add(c)
            db.flush()
        cats[slug] = c


def seed_real_catalogue(db, cats: dict, vendors: dict, brands: dict, rng: random.Random) -> int:
    if not DATA.exists():
        return 0
    _ensure_categories(db, cats)
    now = utcnow()
    rows = json.loads(DATA.read_text(encoding="utf8"))
    hub = vendors["wasla-fashion-hub"]
    made: list[Product] = []
    for r in rows:
        mapped = MAP.get(r["category"])
        if not mapped or r["id"] not in AR:
            continue
        leaf, noun, sizes = mapped
        vend = vendors.get(VENDOR.get(r["category"], ""), hub)
        name = AR[r["id"]]
        price = round(float(r["price"]) * 0.9, 2)  # AED-ish demo prices
        sale = round(price * rng.choice((0.9, 0.8, 0.75, 0.6)), 2) if rng.random() < 0.45 else None
        gender = {"mens-shirts": "men", "mens-shoes": "men", "mens-watches": "men", "womens-dresses": "women", "womens-shoes": "women", "womens-bags": "women",
                  "womens-watches": "women", "womens-jewellery": "women", "tops": "kids"}.get(r["category"], "unisex")
        imgs = [f"/products/dj/{r['id']}/{i + 1}.webp" for i in range(min(4, len(r["images"])))]
        p = Product(vendor_id=vend.id, category_id=cats[leaf].id, brand_id=None, name=name, slug=f"dj-{r['id']}-{slugify(r['title'])[:40]}" or f"dj-{r['id']}",
                    description=f"{name} — {noun} من وصلة، بجودة مضمونة وتوصيل لكل المحافظات.\n{r.get('description', '')}", price=price, sale_price=sale,
                    is_featured=r["id"] % 9 == 0, is_active=True, rating=round(max(3.8, min(5.0, float(r.get("rating") or 4.2) + 0.9)), 1),
                    total_reviews=rng.randint(3, 140), view_count=rng.randint(20, 1500), sales_count=rng.randint(0, 120), gender=gender,
                    fast_delivery=rng.random() < 0.35, is_flash_sale=r["id"] % 17 == 0, flash_ends_at=now + timedelta(days=3) if r["id"] % 17 == 0 else None,
                    keywords=f"{name} {r['title']} {noun}", source_platform=None, created_at=now - timedelta(days=rng.randint(1, 90)),
                    specs=[{"label": "النوع", "value": noun}] + ([{"label": "العلامة", "value": r["brand"]}] if r.get("brand") else []))
        db.add(p)
        db.flush()
        for i, path in enumerate(imgs):
            db.add(ProductImage(product_id=p.id, color_key="default", color_name="الأساسي", path=path, sort_order=i, is_primary=i == 0))
        for si, size in enumerate(sizes or ["مقاس واحد"]):
            key = slugify(size) or "os"
            db.add(ProductVariant(product_id=p.id, sku=f"DJ-{r['id']}-{key}".upper(), option_name="اللون / المقاس", option_value=f"الأساسي / {size}",
                                  price=round(price + si * 0.5, 2), stock_qty=rng.randint(4, 60),
                                  meta={"color_key": "default", "color_name": "الأساسي", "color_hex": None, "size_key": key, "size": size, "images": imgs}))
        p.image = imgs[0]
        made.append(p)
    db.commit()

    extra = int(os.environ.get("WASLA_SEED_EXTRA") or 0)
    total = db.scalar(select(__import__("sqlalchemy").func.count(Product.id))) or 0
    n = 0
    while extra and total < extra and made:
        src = made[n % len(made)]
        n += 1
        variants = list(src.variants)
        clone = Product(vendor_id=src.vendor_id, category_id=src.category_id, name=f"{src.name} — موديل {n}", slug=f"{src.slug}-c{n}", description=src.description,
                        price=round(src.price * rng.uniform(0.7, 1.4), 2), sale_price=None,  # sale set below is_active=True, rating=round(rng.uniform(3.8, 5), 1),
                        total_reviews=rng.randint(0, 80), view_count=rng.randint(0, 900), sales_count=rng.randint(0, 60), gender=src.gender,
                        fast_delivery=rng.random() < 0.3, keywords=src.keywords, specs=src.specs, created_at=now - timedelta(days=rng.randint(1, 120)))
        db.add(clone)
        db.flush()
        imgs = [im.path for im in src.images]
        for i, path in enumerate(imgs):
            db.add(ProductImage(product_id=clone.id, color_key="default", color_name="الأساسي", path=path, sort_order=i, is_primary=i == 0))
        for v in variants:
            db.add(ProductVariant(product_id=clone.id, sku=f"{v.sku}-C{n}", option_name=v.option_name, option_value=v.option_value,
                                  price=round(clone.price + (v.price - src.price), 2), stock_qty=rng.randint(4, 60), meta=v.meta))
        if rng.random() < 0.4:
            clone.sale_price = round(clone.price * rng.choice((0.9, 0.8, 0.75, 0.6)), 2)
        clone.image = src.image
        total += 1
        if n % 100 == 0:
            db.commit()
    db.commit()
    force_sales_on_newest(db)
    return len(made)


def force_sales_on_newest(db, n: int = 12) -> None:
    for p in db.scalars(select(Product).where(Product.is_active.is_(True)).order_by(Product.created_at.desc()).limit(n)):
        if not p.sale_price:
            p.sale_price = round(float(p.price) * 0.8, 2)
        p.is_flash_sale = p.id % 3 == 0
    db.commit()
