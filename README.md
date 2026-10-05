<div align="center">

<img src="apps/web/public/icons/icon-192.png" width="96" alt="وصلة">

# وصلة · Wasla

**سوق إلكتروني سوري متكامل** — تسوق محلي وعالمي (شي إن، نون، أمازون…)، طلبات أكل وتوصيل، مشاوير وشحن، ولوحة إدارة كاملة.<br>
Next.js 16 · FastAPI · SQLite/PostgreSQL · تطبيق أندرويد (APK)

[⬇️ تنزيل تطبيق الأندرويد (APK)](../../releases/latest) &nbsp;·&nbsp; [🚀 التشغيل السريع](#-التشغيل-السريع) &nbsp;·&nbsp; [📸 لقطات](#-لقطات-الشاشة) &nbsp;·&nbsp; [English](#english)

</div>

---

## ✨ المميزات

| | |
|---|---|
| 🛍️ **تسوق وصلة** | كتالوج بآلاف المنتجات: فلاتر ذكية (لون/مقاس/سعر/براند/تقييم…)، بحث بالصورة، مقارنة، مفضلة بقوائم، متابعة المتاجر، تقييمات بمكافآت رصيد، أسئلة وأجوبة |
| 🎨 **ألوان ومقاسات ديناميكية** | لكل لون مقاساته وصوره وسعره ومخزونه المستقل (من XS حتى 6XL ومقاسات الأطفال) |
| 🌍 **تسوق عالمي** | الصقي رابط منتج من SHEIN/Amazon/Noon/Temu/Trendyol ← عرض سعر بالليرة ← موافقة ← دفع ← شراء على دفعات |
| 🍽️ **طلباتي (Express)** | مطاعم ومخابز وبقالة: أطباق بأحجام وإضافات، عروض، طلب وتتبع، دفع عند الاستلام |
| 🛵 **مشوار وشحن** | مشاوير محلية واستلام/إرسال طرود بين المحافظات بتسعير فوري |
| 💳 **دفع وتوصيل** | شام كاش · الهرم · الفؤاد · رصيد المتجر، كوبونات، هدايا، تتبع حي على الخريطة، تسليم برمز OTP، إرجاع واستبدال واسترداد |
| 🧑‍💼 **لوحة الإدارة** | لوحة تحكم، طلبات وتسليم، طلبات الشراء والدفعات، المنتجات (ألوان/مقاسات/مواصفات)، التصنيفات، الكوبونات، المستخدمون والمحفظة، النشر على واتساب، إشعارات صوتية فورية |
| 📱 **تطبيق أندرويد** | APK جاهز للتنزيل (غلاف Capacitor) + يعمل كـ PWA |

## 📸 لقطات الشاشة

<table>
<tr>
<td width="62%"><img src="docs/images/desktop/home.png" alt="الرئيسية"></td>
<td width="19%"><img src="docs/images/mobile/home.png" alt="الرئيسية - جوال"></td>
<td width="19%"><img src="docs/images/mobile/product_2.png" alt="صفحة المنتج - جوال"></td>
</tr>
<tr>
<td colspan="3" align="center"><sub>الرئيسية بتصميم الهوية الجديدة · صفحة المنتج بألوان ومقاسات ديناميكية</sub></td>
</tr>
</table>

<table>
<tr>
<td width="50%"><img src="docs/images/desktop/product_880.png" alt="منتج"></td>
<td width="50%"><img src="docs/images/desktop/cart.png" alt="السلة"></td>
</tr>
<tr>
<td width="50%"><img src="docs/images/desktop/express.png" alt="طلباتي"></td>
<td width="50%"><img src="docs/images/desktop/express_items_1.png" alt="طبق"></td>
</tr>
<tr>
<td width="50%"><img src="docs/images/desktop/express_errand.png" alt="مشوار وشحن"></td>
<td width="50%"><img src="docs/images/desktop/browse.png" alt="تسوق عالمي"></td>
</tr>
</table>

<table>
<tr>
<td width="25%"><img src="docs/images/mobile/express.png" alt="طلباتي - جوال"></td>
<td width="25%"><img src="docs/images/mobile/express_items_1.png" alt="طبق - جوال"></td>
<td width="25%"><img src="docs/images/mobile/cart.png" alt="السلة - جوال"></td>
<td width="25%"><img src="docs/images/mobile/profile.png" alt="الحساب - جوال"></td>
</tr>
</table>

**لوحة الإدارة**

<table>
<tr>
<td width="50%"><img src="docs/images/desktop/admin.png" alt="لوحة التحكم"></td>
<td width="50%"><img src="docs/images/desktop/admin_orders_1.png" alt="تفاصيل طلب"></td>
</tr>
<tr>
<td width="50%"><img src="docs/images/desktop/admin_products_2.png" alt="تعديل منتج"></td>
<td width="50%"><img src="docs/images/desktop/admin_express_orders.png" alt="طلبات الطعام"></td>
</tr>
</table>

## 🚀 التشغيل السريع

**المتطلبات:** [Node.js 20+](https://nodejs.org) و [Python 3.11+](https://www.python.org/downloads/) — لا شيء آخر (قاعدة البيانات SQLite تُنشأ تلقائياً).

```bash
git clone https://github.com/LinaAhmadGhojan/wasla-ecommerce.git
cd wasla-ecommerce
npm run setup     # يجهّز البيئة + البيانات التجريبية (مرة واحدة)
npm run dev       # يشغّل الباك والواجهة معاً
```

ثم افتحي:

| | الرابط | الدخول |
|---|---|---|
| 🛍️ المتجر | http://localhost:3030 | `customer@wasla.test` / `password` |
| 🧑‍💼 الإدارة | http://localhost:3030/admin | `admin@wasla.test` / `password` |
| 📖 توثيق الـ API | http://localhost:8030/docs | — |

حسابات تجريبية أخرى: `seller@wasla.test` (بائع) · `driver@wasla.test` (مندوب) — كلمة المرور `password`.

| الأمر | الوظيفة |
|---|---|
| `npm run dev` | تطوير (إعادة تحميل تلقائية) |
| `npm start` | وضع الإنتاج (build + start) |
| `npm run seed:reset` | إعادة تهيئة البيانات التجريبية من الصفر |
| `npm test` | اختبارات الـ API (11 اختبار شامل) |
| `npm run apk` | بناء تطبيق الأندرويد |

> **بيانات تجريبية:** ~190 منتجاً بصور حقيقية (كتالوج DummyJSON التجريبي + منتجات ملابس/حقائب من SHEIN). لاختبار الأداء بألف منتج: `WASLA_SEED_EXTRA=1000 npm run seed:reset` (نسخ بأسعار وأسماء مختلفة). أضيفي منتجاتك وصورك من `/admin/products`.

## 📱 تطبيق الأندرويد

حمّلي `wasla-debug.apk` من صفحة **[Releases](../../releases/latest)** وثبّتيه (فعّلي «التثبيت من مصادر غير معروفة»).

التطبيق غلاف أصلي حول الموقع، فيحتاج الموقع شغّالاً. النسخة المنشورة مضبوطة على عنوان تجريبي؛ لبناء نسخة بعنوان موقعك:

```bash
CAPACITOR_SERVER_URL=https://your-domain.com npm run apk     # → apps/mobile/wasla-debug.apk
```

يحتاج Android SDK و JDK 17 (يُكتشف JDK المرفق مع Android Studio تلقائياً). للنشر على Google Play وقّعي نسخة release بمفتاحك.

## 🗂️ هيكل المشروع

```
apps/
  api/                 FastAPI · SQLAlchemy 2 · Pydantic v2          (المنفذ 8030)
  web/                 Next.js 16 · React 19 · Tailwind 4 (RTL)      (المنفذ 3030)
  mobile/              تطبيق أندرويد (Capacitor)
  whatsapp-gateway/    بوابة واتساب (Node) — اختيارية
  image-search-service/ خدمة CLIP للبحث بالصورة — اختيارية
scripts/               setup · dev · seed
docs/images/           لقطات الشاشة
```

الواجهة تتكلم مع الـ API عبر نفس العنوان (`/api/*` و`/storage/*` تُمرَّر إلى FastAPI) — بدون CORS.

## ⚙️ الإعدادات (اختيارية)

انسخي `apps/api/.env.example` إلى `apps/api/.env`. أهم المتغيرات (بادئة `WASLA_`): قاعدة البيانات (SQLite/PostgreSQL)، بوابة واتساب، FCM، البحث بالصورة (محلي أو CLIP)، تسجيل الدخول الاجتماعي. دون إعدادات: الرسائل ورموز OTP تظهر في **الإدارة ← الرسائل الصادرة** وفي استجابة الـ API (وضع التطوير).

**التسعير:** أسعار المنتجات بالدرهم، وسعر الزبون = `round(درهم × سعر الصرف) + رسوم` (منتج 75 / إكسسوار 50 ل.س) — تُعدَّل من الإدارة ← سعر الصرف. أسعار طلباتي بالليرة مباشرة.

## 🧱 لماذا FastAPI؟

ليس «أفضل» من Laravel بل خيار مختلف: async، نماذج مُتحقَّق منها بالأنواع، وتوثيق OpenAPI تلقائي (`/docs`) يخدم الويب والموبايل. Laravel أغنى جاهزية (queues، scheduler، mail…) وهنا رُكّبت هذه الأجزاء يدوياً (صندوق رسائل بقاعدة البيانات، مصادقة بالتوكن، مصنع CRUD للإدارة). المشروع تحويل كامل لنسخة Laravel + Vue الأصلية بنفس الميزات والجداول والمسارات.

---

## English

**Wasla** is a full Syrian marketplace: local shopping with per-colour size/price/stock variants, "buy from anywhere" (paste a SHEIN/Amazon/Noon/Temu/Trendyol link → SYP quote → purchase request), food & grocery delivery (**Express**), errands & parcels, a complete admin panel, WhatsApp publishing, and an Android app.

```bash
git clone https://github.com/LinaAhmadGhojan/wasla-ecommerce.git && cd wasla-ecommerce
npm run setup      # Python venv + deps, demo data (~190 products with photos), web deps
npm run dev        # API :8030 + storefront :3030
```

Store `http://localhost:3030` (`customer@wasla.test` / `password`) · Admin `/admin` (`admin@wasla.test` / `password`) · API docs `http://localhost:8030/docs`.
Requires Node 20+ and Python 3.11+. Tests: `npm test`. Android APK: [Releases](../../releases/latest) or `CAPACITOR_SERVER_URL=https://your-domain npm run apk`.

Stack: Next.js 16 (App Router, React 19, Tailwind 4) · FastAPI + SQLAlchemy 2 + Pydantic v2 · SQLite (or any SQL via `WASLA_DATABASE_URL`) · Capacitor Android shell.
