"use client";

import Link from "next/link";
import { Suspense, useEffect, useRef, useState } from "react";
import { ArrowLeft, Bike, ChevronLeft, ChevronRight, Globe2, Headset, ShieldCheck, Store, Truck, UtensilsCrossed, Wallet } from "lucide-react";
import { api } from "@/lib/api";
import { getRecentlyViewedIds, rememberChannel } from "@/lib/local";
import { useAuth } from "@/components/providers";
import { Img, PageLoader } from "@/components/ui";
import { CatalogBrowser } from "./CatalogBrowser";
import { ProductCard } from "./ProductCard";
import { ProductGridSkeleton } from "./ProductCard";


const TILES = [
  { href: "/", key: "store", label: "تسوق وصلة", sub: "ملابس وإكسسوارات", icon: Store, chip: "bg-teal-600", ring: "ring-teal-600/30" },
  { href: "/express", key: "express", label: "طلباتي", sub: "أكل وتوصيل", icon: UtensilsCrossed, chip: "bg-amber-600", ring: "ring-amber-600/30" },
  { href: "/browse", key: "world", label: "تسوق عالمي", sub: "شي إن · نون · أمازون", icon: Globe2, chip: "bg-indigo-600", ring: "ring-indigo-600/30" },
  { href: "/express/errand", key: "errand", label: "مشوار وشحن", sub: "طرود ومشاوير", icon: Bike, chip: "bg-rose-600", ring: "ring-rose-600/30" },
];

/** Four compact service shortcuts — one row on every screen size. */
export function ServiceTiles({ active = "store" }: { active?: string }) {
  return (
    <nav aria-label="الخدمات" className="grid grid-cols-4 gap-2 sm:gap-3">
      {TILES.map((t) => { const I = t.icon; const on = t.key === active; return (
        <Link key={t.key} href={t.href} onClick={() => (t.key === "store" || t.key === "express") && rememberChannel(t.key)}
          className={`group flex flex-col items-center gap-1 rounded-2xl bg-white px-1 py-2.5 text-center shadow-card ring-1 transition hover:-translate-y-0.5 hover:shadow-pop sm:flex-row sm:gap-3 sm:px-4 sm:text-start ${on ? `ring-2 ${t.ring}` : "ring-line"}`}>
          <span className={`grid size-9 shrink-0 place-items-center rounded-xl text-white shadow-sm sm:size-11 ${t.chip}`}><I size={20} strokeWidth={2} /></span>
          <span className="min-w-0"><strong className="block text-[11.5px] font-extrabold leading-tight sm:text-sm">{t.label}</strong><em className="hidden truncate text-xs not-italic text-muted sm:block">{t.sub}</em></span>
        </Link>); })}
    </nav>
  );
}

export function ChannelCards({ active = "store" }: { active?: "store" | "express" }) {
  return (
    <div className="grid grid-cols-2 gap-2.5 sm:gap-4" aria-label="اختر نوع التسوق">
      <Link href="/" onClick={() => rememberChannel("store")} className={`group relative overflow-hidden rounded-3xl p-3.5 text-white shadow-[0_18px_36px_-20px_#07586a] transition hover:-translate-y-0.5 sm:p-5 ${active === "store" ? "ring-4 ring-[#0b7a8c]/25" : ""}`} style={{ background: "linear-gradient(135deg,#0e93a8,#07586a)" }}>
        <span className="pointer-events-none absolute -start-6 -top-8 size-32 rounded-full bg-white/10 transition group-hover:scale-125" />
        <span className="relative flex items-center gap-3">
          <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-white/20 sm:size-14"><Store className="size-6 sm:size-7" /></span>
          <span className="min-w-0"><strong className="block text-[15px] font-extrabold sm:text-xl">تسوق وصلة</strong><em className="block truncate text-[11px] not-italic text-white/85 sm:text-sm">ملابس · إكسسوارات · محلي</em></span>
        </span>
      </Link>
      <Link href="/express" onClick={() => rememberChannel("express")} className={`group relative overflow-hidden rounded-3xl p-3.5 text-white shadow-[0_18px_36px_-20px_#8a4b12] transition hover:-translate-y-0.5 sm:p-5 ${active === "express" ? "ring-4 ring-[#c4681a]/30" : ""}`} style={{ background: "linear-gradient(135deg,#e08a2a,#b25a14)" }}>
        <span className="pointer-events-none absolute -end-6 -bottom-10 size-32 rounded-full bg-white/10 transition group-hover:scale-125" />
        <span className="absolute end-3 top-3 rounded-full bg-white px-2 py-0.5 text-[10px] font-extrabold text-[#b25a14]">جديد</span>
        <span className="relative flex items-center gap-3">
          <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-white/20 sm:size-14"><UtensilsCrossed className="size-6 sm:size-7" /></span>
          <span className="min-w-0"><strong className="block text-[15px] font-extrabold sm:text-xl">طلباتي</strong><em className="block truncate text-[11px] not-italic text-white/90 sm:text-sm">توصيل أكل · مطاعم قريبة</em></span>
        </span>
      </Link>
    </div>
  );
}

const PLATFORMS = [
  { slug: "shein", name: "شي إن", logo: "/images/platforms/shein.svg" },
  { slug: "noon", name: "نون", logo: "/images/platforms/noon.svg" },
  { slug: "amazon", name: "أمازون", logo: "/images/platforms/amazon.svg" },
  { slug: "temu", name: "تيمو", logo: "/images/platforms/temu.svg" },
  { slug: "trendyol", name: "ترينديول", logo: "/images/platforms/trendyol.svg" },
];

export function GlobalStores() {
  return (
    <section aria-labelledby="global-title" className="rounded-2xl bg-white p-2.5 shadow-card ring-1 ring-line sm:p-3">
      <div className="mb-1.5 flex items-center justify-between sm:mb-2">
        <h2 id="global-title" className="text-[11px] font-extrabold text-muted sm:text-xs">تسوّقي من متاجر عالمية</h2>
        <Link href="/buy-from-anywhere" className="text-[11px] font-extrabold text-brand sm:text-xs">الصقي رابط المنتج ←</Link>
      </div>
      <div className="flex items-center justify-between gap-2 sm:justify-start sm:gap-3">
        {PLATFORMS.map((p) => (
          <Link key={p.slug} href={`/buy-from-anywhere?platform=${p.slug}`} aria-label={p.name} className="block w-full max-w-[9rem] overflow-hidden rounded-xl ring-1 ring-line transition hover:-translate-y-0.5 hover:shadow-card hover:ring-brand sm:w-32">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={p.logo} alt={p.name} width={200} height={64} decoding="async" fetchPriority="high" className="block aspect-[200/64] w-full" />
          </Link>
        ))}
      </div>
    </section>
  );
}

export function TrustStrip() {
  const items = [
    { icon: Truck, t: "توصيل لكل المحافظات", d: "تتبع حي لطلبك" },
    { icon: Wallet, t: "أسعار واضحة بالليرة", d: "بدون مفاجآت" },
    { icon: ShieldCheck, t: "دفع آمن", d: "شام كاش · الهرم · الفؤاد" },
    { icon: Headset, t: "دعم عبر واتساب", d: "نرد بسرعة" },
  ];
  return (
    <div className="grid grid-cols-2 gap-2.5 md:grid-cols-4">
      {items.map(({ icon: I, t, d }) => (
        <div key={t} className="card flex items-center gap-3 !rounded-2xl p-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand-soft text-brand"><I size={20} /></span>
          <div className="min-w-0"><p className="truncate text-[13px] font-extrabold">{t}</p><p className="truncate text-[11px] text-muted">{d}</p></div>
        </div>
      ))}
    </div>
  );
}

function Rail({ title, eyebrow, href, children }: { title: string; eyebrow?: string; href?: string; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const by = (d: number) => ref.current?.scrollBy({ left: d * (ref.current.clientWidth * 0.8), behavior: "smooth" });
  return (
    <section>
      <div className="mb-3 flex items-end justify-between gap-2">
        <div><p className="eyebrow">{eyebrow}</p><h2 className="h-title">{title}</h2></div>
        <div className="flex items-center gap-1.5">
          {href && <Link href={href} className="btn btn-soft btn-sm">عرض الكل <ArrowLeft size={14} /></Link>}
          <button onClick={() => by(1)} aria-label="السابق" className="hidden size-8 place-items-center rounded-full border border-line bg-white hover:border-brand hover:text-brand md:grid"><ChevronRight size={16} /></button>
          <button onClick={() => by(-1)} aria-label="التالي" className="hidden size-8 place-items-center rounded-full border border-line bg-white hover:border-brand hover:text-brand md:grid"><ChevronLeft size={16} /></button>
        </div>
      </div>
      <div ref={ref} className="no-scrollbar scroll-x -mx-3 flex gap-3 px-3 pb-2 sm:mx-0 sm:px-0">{children}</div>
    </section>
  );
}

const SEE_ALL: Record<string, string> = { trending: "/shop?section=bestsellers", new_arrivals: "/shop?section=new", recommended: "/shop?section=recommended", top_rated: "/shop?section=top_rated", recently_viewed: "/shop", favorites: "/favorites" };

export function HomeSections() {
  const { user, ready } = useAuth();
  const [sections, setSections] = useState<any[] | null>(null);
  useEffect(() => {
    if (!ready) return;
    let alive = true;
    (async () => {
      try {
        const d = await api.get("/v1/home");
        const list: any[] = d.sections || [];
        const rv = list.find((s) => s.key === "recently_viewed");
        if (rv) {
          const ids = getRecentlyViewedIds().slice(0, 8);
          if (ids.length) {
            try { const r = await api.get("/products", { ids: ids.join(",") }); const m = new Map((r.data || []).map((p: any) => [p.id, p])); rv.products = ids.map((i) => m.get(i)).filter(Boolean); } catch { /* ignore */ }
          }
        }
        if (alive) setSections(list);
      } catch { if (alive) setSections([]); }
    })();
    return () => { alive = false; };
  }, [ready, user?.id]);

  if (!sections) return <ProductGridSkeleton n={4} />;
  const PERSONAL = ["recently_viewed", "favorites"];
  // a tiny catalogue would repeat the same products in every rail — only show the rails when there is enough variety
  const variety = new Set(sections.filter((s) => !PERSONAL.includes(s.key)).flatMap((s) => (s.products || []).map((p: any) => p.id))).size;
  const visible = sections.filter((s) => (s.products?.length || s.login_required) && (PERSONAL.includes(s.key) || variety > 12));
  return (
    <div className="space-y-7">
      {visible.map((s) => (
        <Rail key={s.key} title={s.title} eyebrow={s.eyebrow} href={SEE_ALL[s.key]}>
          {s.products?.length ? s.products.map((p: any) => <div key={p.id} className="w-[10.5rem] shrink-0 snap-start sm:w-56"><ProductCard product={p} /></div>) : (
            <div className="card w-full p-6 text-center text-sm text-muted">{s.empty_hint} {s.login_required && <Link href="/login" className="font-extrabold text-brand">تسجيل الدخول</Link>}</div>
          )}
        </Rail>
      ))}
    </div>
  );
}

export function CategoryCards() {
  const [cats, setCats] = useState<any[]>([]);
  useEffect(() => { api.get("/categories").then((d) => setCats((d || []).filter((c: any) => !c.parent_id))).catch(() => {}); }, []);
  if (!cats.length) return null;
  return (
    <section>
      <div className="mb-3"><p className="eyebrow">تصنيفات</p><h2 className="h-title">تسوقي حسب الفئة</h2></div>
      <div className="grid grid-cols-4 gap-2.5 sm:grid-cols-4 lg:grid-cols-8">
        {cats.map((c) => (
          <Link key={c.id} href={`/shop?category_id=${c.id}`} className="card group flex flex-col items-center gap-1.5 !rounded-2xl px-1.5 py-3.5 text-center transition hover:-translate-y-1 hover:border-brand">
            <span className="grid size-12 place-items-center rounded-2xl bg-brand-soft text-2xl transition group-hover:scale-110">{c.icon || "🛍️"}</span>
            <span className="text-[12px] font-extrabold leading-tight">{c.name}</span>
          </Link>
        ))}
      </div>
    </section>
  );
}

export function IdeaCard() {
  return (
    <section className="card relative overflow-hidden !rounded-3xl bg-gradient-to-l from-brand-deep to-brand p-6 text-white sm:p-9">
      <div className="relative z-10 grid items-center gap-6 md:grid-cols-[1.2fr_1fr]">
        <div>
          <h2 className="text-2xl font-extrabold sm:text-3xl">متاجر كثيرة… <span className="text-amber-300">وصلة واحدة</span></h2>
          <p className="mt-3 max-w-lg text-sm leading-relaxed text-white/85 sm:text-base">نجمع لكِ الأفضل من أكثر من مصدر — تسوقي من وصلة ومن أشهر المتاجر العالمية في مكان واحد، وتابعي طلبك خطوة بخطوة.</p>
          <div className="mt-5 flex flex-wrap gap-2.5"><Link href="/shop" className="btn btn-white btn-lg">ابدئي التسوق</Link><Link href="/browse" className="btn btn-lg border border-white/40 text-white hover:bg-white/10">تسوق عالمي</Link></div>
        </div>
        <Img src="/brand/illustrations/onboarding-many-stores.png" alt="متاجر كثيرة وصلة واحدة" className="mx-auto max-h-60 w-auto object-contain drop-shadow-2xl" fallback="🛒" />
      </div>
      <span className="pointer-events-none absolute -start-16 -bottom-20 size-64 rounded-full bg-white/10" />
    </section>
  );
}

export function HomePage() {
  return (
    <>
    <div className="bg-gradient-to-b from-[var(--header-to)] via-[var(--brand)]/55 to-transparent pb-5 pt-3 sm:pb-8">
      <div className="wrap"><ServiceTiles active="store" /></div>
    </div>
    <div className="wrap -mt-1 space-y-3 pb-2.5 sm:space-y-6 sm:pb-5">
      <GlobalStores />
      <Suspense fallback={<PageLoader />}><CatalogBrowser variant="home" /></Suspense>
      <TrustStrip />
      <CategoryCards />
      <HomeSections />
      <IdeaCard />
    </div>
    </>
  );
}
