# صفحات متجر وصلة: من Laravel/Vue إلى Next.js

المتجر الجديد (`apps/web`) بيشتغل على API تبع Laravel مباشرة (`API_ORIGIN=http://127.0.0.1:8000`).
Laravel بيضل هو الباك إند (الطلبات، المخزون، الدفع، اللوحة)، و Next.js بس للواجهة.

| # | الصفحة | رابط Laravel (Vue) | صفحة Next.js | بتفتح مع Laravel | التصميم الجديد |
|---|--------|--------------------|--------------|-------------------|-----------------|
| 1 | الرئيسية | `/` | `/` | ✅ | ✅ منتجات فوراً + فئات |
| 2 | المتجر والفلاتر | `/shop` | `/shop` | ✅ | ✅ |
| 3 | المنتج | `/product/{id}` | `/product/[id]` | ✅ | ⏳ |
| 4 | السلة | `/cart` | `/cart` | ✅ | ⏳ |
| 5 | إتمام الطلب | `/checkout` | `/checkout` | ✅ | ⏳ (ننقل صفحة واحدة متل PR #48) |
| 6 | تأكيد الطلب | `/order-confirmation` | `/order-confirmation` | ✅ | ⏳ |
| 7 | تتبع الطلب | `/orders/{id}/track` | `/orders/[id]/track` | ✅ | ⏳ |
| 8 | الفاتورة | `/orders/{id}/invoice` | `/orders/[id]/invoice` | ✅ | ⏳ |
| 9 | طلباتي (متابعة) | `/my-requests` | `/my-requests` | ✅ | ⏳ |
| 10 | حسابي | `/profile` | `/profile` | ✅ | ⏳ |
| 11 | عناويني | `/addresses` | `/addresses` | ✅ | ⏳ |
| 12 | المفضلة | `/favorites` | `/favorites` | ✅ | ⏳ |
| 13 | صفحة متجر | `/stores/{vendor}` | `/stores/[id]` | ✅ | ⏳ |
| 14 | مقارنة | `/compare` | `/compare` | ✅ | ⏳ |
| 15 | دخول | `/login` | `/login` | ✅ | ✅ اللوغو الجديد |
| 16 | تسجيل | `/register` | `/register` | ✅ | ✅ اللوغو الجديد |
| 17 | نسيت كلمة المرور | `/forgot-password` | `/forgot-password` | ✅ | ⏳ |
| 18 | تعيين كلمة المرور | `/reset-password` | `/reset-password` | ✅ | ⏳ |
| 19 | لصق رابط منتج | `/buy-from-anywhere` | `/buy-from-anywhere` | ✅ | ⏳ |
| 20 | تسوق عالمي | `/browse` | `/browse` | ✅ | ⏳ |
| 21 | منصة عالمية | `/browse/{platform}` | `/browse/[platform]` | ✅ (تحويل مقصود) | ⏳ |
| 22 | منتج عالمي | `/browse/{platform}/product/{id}` | `/browse/[platform]/product/[id]` | لسا ما انجرّبت | ⏳ |
| 23 | طلباتي (أكل) | `/express` | `/express` | ✅ | ⏳ |
| 24 | مشوار وشحن | `/express/errand` | `/express/errand` | ✅ | ⏳ |
| 25 | متجر أكل | `/express/stores/{id}` | `/express/stores/[id]` | لسا ما انجرّبت (ما في بيانات) | ⏳ |
| 26 | صنف أكل | `/express/items/{id}` | `/express/items/[id]` | لسا ما انجرّبت (ما في بيانات) | ⏳ |
| — | الإرجاع | — | `/returns` | ✅ | ⏳ (صفحة زيادة بـ Next) |

## الخطوات الجاية
1. تصميم صفحة المنتج والسلة وإتمام الطلب بنفس الهوية.
2. تجربة كاملة: دخول ← سلة ← طلب ← تتبع، على Laravel.
3. النشر: Next على دومين المتجر، و Laravel يضل على `/api`.
