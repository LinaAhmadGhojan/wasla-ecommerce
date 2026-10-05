"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ExternalLink, Link2, Search, ShoppingCart, Sparkles } from "lucide-react";
import { api, ApiError, errMsg } from "@/lib/api";
import { addExternalGuestItem } from "@/lib/local";
import { cx, formatSyp } from "@/lib/format";
import { useConfig, useToast } from "@/components/providers";
import { EmptyState, Img, PageLoader, Pagination, QtyStepper, Skeleton } from "@/components/ui";

const BRAND: Record<string, string> = { shein: "from-neutral-900 to-neutral-700", temu: "from-orange-500 to-orange-600", noon: "from-yellow-400 to-yellow-500", amazon: "from-slate-800 to-slate-900", trendyol: "from-orange-500 to-red-500" };
const searchUrl = (slug: string, q: string) => {
  const e = encodeURIComponent(q.trim() || slug);
  return ({ shein: `https://ar.shein.com/pdsearch/${e}/`, amazon: `https://www.amazon.ae/s?k=${e}`, noon: `https://www.noon.com/uae-en/search/?q=${e}`, trendyol: `https://www.trendyol.com/sr?q=${e}`, temu: `https://www.temu.com/search_result.html?search_key=${e}` } as any)[slug] || `https://www.google.com/search?q=${e}`;
};

/* ───────────────────────────── hub ───────────────────────────── */
export function BrowseHub() {
  const [platforms, setPlatforms] = useState<any[] | null>(null);
  useEffect(() => { api.get("/v1/external-platforms").then(setPlatforms).catch(() => setPlatforms([])); }, []);
  return (
    <div>
      <section className="bg-gradient-to-l from-brand-deep to-brand text-white">
        <div className="wrap py-9 sm:py-14">
          <p className="mb-2 flex items-center gap-1.5 text-xs font-extrabold text-white/80"><Sparkles size={14} /> تسوق عالمي</p>
          <h1 className="text-3xl font-extrabold sm:text-4xl">تصفّحي داخل المنصة</h1>
          <p className="mt-3 max-w-2xl leading-relaxed text-white/85">اختاري SHEIN أو Trendyol أو Temu أو Noon أو Amazon — تصفّحي الأقسام والمنتجات داخل وصلة بسعر واضح بالليرة، أو <Link href="/buy-from-anywhere" className="font-extrabold underline">الصقي رابط منتج</Link>.</p>
        </div>
      </section>
      <div className="wrap -mt-6 pb-4">
        {!platforms ? <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{[1, 2, 3].map((i) => <Skeleton key={i} className="h-40" />)}</div> : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {platforms.map((p) => (
              <Link key={p.slug} href={p.slug === "shein" ? "/buy-from-anywhere?platform=shein" : `/browse/${p.slug}`} className="card group flex items-center gap-4 !rounded-3xl p-5 transition hover:-translate-y-1 hover:shadow-pop">
                {/* eslint-disable-next-line @next/next/no-img-element */}<img src={p.logo} alt={p.name} width={200} height={64} decoding="async" className="aspect-[200/64] w-32 shrink-0 rounded-xl ring-1 ring-line" />
                <div className="min-w-0"><h2 className="text-lg font-extrabold">{p.name}</h2><p className="text-xs text-muted">عملة المتجر: {p.currency} · {p.country}</p><span className="mt-1.5 inline-flex items-center gap-1 text-sm font-extrabold text-brand transition group-hover:gap-2">{p.slug === "shein" ? "اطلبي برابط المنتج" : "ادخلي للتصفح"} <ArrowLeft size={15} /></span></div>
              </Link>))}
          </div>)}
        <p className="mt-5 rounded-2xl bg-white p-4 text-center text-xs text-muted ring-1 ring-line">حالياً التصفح يعمل بكتالوج تجريبي داخل وصلة. عند ربط SearchAPI/OTAPI تظهر نتائج حقيقية من المنصات.</p>
      </div>
    </div>
  );
}

/* ───────────────────────────── platform browse ───────────────────────────── */
export function BrowsePlatform({ slug }: { slug: string }) {
  const cfg = useConfig();
  const [meta, setMeta] = useState<any>(null);
  const [cats, setCats] = useState<any[]>([]);
  const [cat, setCat] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ products: any[]; meta: any } | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => { api.get(`/v1/browse/${slug}/categories`).then((d) => { setMeta(d.platform); setCats(d.categories || []); }).catch((e) => setErr(errMsg(e, "منصة غير متاحة"))); }, [slug]);
  useEffect(() => {
    setData(null);
    api.get(`/v1/browse/${slug}/products`, { category: cat || undefined, q: query || undefined, page }).then((d) => { setMeta(d.platform); setData(d); }).catch((e) => { setErr(errMsg(e)); setData({ products: [], meta: { last_page: 1 } }); });
  }, [slug, cat, query, page]);
  return (
    <div className="wrap py-5">
      <header className="mb-4 flex flex-wrap items-center gap-3">
        <Link href="/browse" className="btn btn-outline btn-sm">← المنصات</Link>
        {meta?.logo && /* eslint-disable-next-line @next/next/no-img-element */ <img src={meta.logo} alt={meta.name} className="h-9 w-auto rounded-lg bg-white p-1.5 ring-1 ring-line" />}
        <div><h1 className="text-xl font-extrabold">{meta?.name || slug}</h1><p className="text-xs text-muted">تصفّحي الأقسام والمنتجات داخل وصلة · الأسعار بالليرة السورية</p></div>
        <Link href="/buy-from-anywhere" className="btn btn-soft btn-sm ms-auto"><Link2 size={14} /> أو الصقي رابط</Link>
      </header>
      <div className="grid gap-5 lg:grid-cols-[14rem_1fr]">
        <aside className="card card-pad lg:sticky lg:top-24 lg:self-start"><h2 className="mb-2 text-sm font-extrabold">الأقسام</h2>
          <div className="no-scrollbar flex gap-1.5 overflow-x-auto lg:flex-col lg:overflow-visible">
            <button className={cx("chip lg:justify-start", !cat && "chip-on")} onClick={() => { setCat(null); setPage(1); }}>الكل</button>
            {cats.map((c) => <div key={c.id} className="contents lg:block lg:space-y-1">
              <button className={cx("chip w-full lg:justify-start", cat === c.id && "chip-on")} onClick={() => { setCat(c.id); setPage(1); }}>{c.name_ar || c.name}</button>
              {(c.children || []).map((ch: any) => <button key={ch.id} className={cx("chip w-full !min-h-8 !text-xs lg:ms-3 lg:justify-start", cat === ch.id && "chip-on")} onClick={() => { setCat(ch.id); setPage(1); }}>{ch.name_ar || ch.name}</button>)}</div>)}</div></aside>
        <main className="min-w-0">
          <form className="mb-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); setQuery(q.trim()); setPage(1); }}><input className="input" type="search" placeholder="ابحثي داخل المنصة…" value={q} onChange={(e) => setQ(e.target.value)} /><button className="btn btn-primary"><Search size={16} /> بحث</button></form>
          <div className="mb-4 rounded-2xl bg-amber-50 p-4 text-sm leading-relaxed text-amber-900 ring-1 ring-amber-200">
            ⚠️ المنتجات أدناه أمثلة تجريبية للتصفح داخل وصلة وليست بيانات حقيقية من {meta?.name || "المنصة"} — روابطها تفتح بحثاً حقيقياً على الموقع الأصلي.
            <div className="mt-2.5 flex flex-wrap gap-2"><a href={searchUrl(slug, query || q)} target="_blank" rel="noopener noreferrer" className="btn btn-sm bg-amber-500 text-white hover:bg-amber-600"><ExternalLink size={14} /> بحث حقيقي على {meta?.name || "الموقع الأصلي"}</a></div>
            <p className="mt-2 text-xs">لقيتي المنتج؟ انسخي رابطه وارجعي لـ <Link href="/buy-from-anywhere" className="font-extrabold underline">اطلبي من أي موقع</Link> لإضافته الفعلية للسلة.</p>
          </div>
          {!data ? <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">{Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="h-64" />)}</div> : !data.products.length ? <EmptyState icon="🧭" title={err || "ما في منتجات بهالقسم حالياً"} /> : (
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
              {data.products.map((p) => (
                <Link key={p.id} href={`/browse/${slug}/product/${p.id}`} className="card group overflow-hidden transition hover:-translate-y-0.5 hover:shadow-pop">
                  <div className="relative aspect-square overflow-hidden bg-brand-tint"><Img src={p.image} alt={p.name} className="size-full object-cover transition duration-500 group-hover:scale-105" /><span className="badge absolute start-2 top-2 bg-white/90 text-brand-strong">تجريبي</span></div>
                  <div className="space-y-1 p-3"><h3 className="line-clamp-2 min-h-9 text-[13px] font-bold">{p.name_ar || p.name}</h3><p className="text-base font-extrabold text-brand-strong">{formatSyp(cfg.syp(p.price, "raw"))}</p>{p.rating && <p className="text-xs font-bold text-amber-600">★ {p.rating}</p>}</div>
                </Link>))}
            </div>)}
          <Pagination page={page} last={data?.meta?.last_page || 1} onChange={(n) => { setPage(n); window.scrollTo({ top: 0, behavior: "smooth" }); }} />
        </main>
      </div>
    </div>
  );
}

/* ───────────────────────────── platform product ───────────────────────────── */
export function BrowseProduct({ slug, id }: { slug: string; id: string }) {
  const cfg = useConfig();
  const toast = useToast();
  const [d, setD] = useState<any>(null);
  const [err, setErr] = useState("");
  const [gi, setGi] = useState(0);
  const [color, setColor] = useState("");
  const [size, setSize] = useState("");
  const [qty, setQty] = useState(1);
  const [added, setAdded] = useState(false);
  useEffect(() => { api.get(`/v1/browse/${slug}/products/${id}`).then((x) => { setD(x); setColor(x.product.colors?.[0] || ""); setSize(x.product.variants?.[0]?.option_value || ""); }).catch((e) => setErr(errMsg(e, "المنتج غير موجود"))); }, [slug, id]);
  if (err) return <div className="wrap py-10"><EmptyState icon="😕" title={err} action={<Link href={`/browse/${slug}`} className="btn btn-primary">رجوع</Link>} /></div>;
  if (!d) return <PageLoader />;
  const p = d.product, q = d.quote;
  const images: string[] = p.images?.length ? p.images : [p.image];
  function add() {
    addExternalGuestItem({ quantity: qty, preview: { platform: d.platform, quote: q, product: { name: p.name_ar || p.name, image: p.image, external_url: p.external_url, external_product_id: null, selected: { sku: `${p.id}-${color}-${size}`, color, color_name: color, size, size_name: size } } } });
    window.dispatchEvent(new CustomEvent("wasla-cart-changed")); setAdded(true); toast("تمت الإضافة للسلة — تسجيل الدخول مطلوب عند الدفع");
  }
  const rows: [string, string, boolean?][] = [["سعر المتجر الأصلي", `${q.original_price} ${q.original_currency}`], ["سعر وصلة", formatSyp(q.wasla_price_syp)], ["الشحن", formatSyp(q.shipping_syp)], ["رسوم الخدمة", formatSyp(q.service_fee_syp)]];
  return (
    <div className="wrap py-5">
      <nav className="mb-3 flex gap-1.5 text-xs font-bold text-muted"><Link href="/browse">المنصات</Link>/<Link href={`/browse/${slug}`}>{d.platform.name}</Link>/<span className="line-clamp-1">{p.name_ar || p.name}</span></nav>
      <div className="grid gap-5 md:grid-cols-2">
        <div className="space-y-2.5"><div className="card relative aspect-square overflow-hidden !rounded-3xl"><Img src={images[gi]} alt={p.name} className="size-full object-cover" /><span className="badge absolute start-3 top-3 bg-white/90 text-brand-strong">منتج تجريبي</span></div>
          {images.length > 1 && <div className="flex gap-2">{images.map((im, i) => <button key={i} onClick={() => setGi(i)} className={cx("size-16 overflow-hidden rounded-xl border-2", i === gi ? "border-brand" : "border-transparent opacity-70")}><Img src={im} alt="" className="size-full object-cover" /></button>)}</div>}</div>
        <div className="card card-pad space-y-4 !rounded-3xl">
          <div><p className="text-xs font-extrabold text-brand">{d.platform.name}</p><h1 className="text-xl font-extrabold">{p.name_ar || p.name}</h1><p className="mt-1 text-sm text-muted">{p.description}</p></div>
          {p.colors?.length > 0 && <div><p className="label !text-sm !text-ink">اللون: <b className="text-brand">{color}</b></p><div className="flex flex-wrap gap-1.5">{p.colors.map((c: string) => <button key={c} className={cx("chip", color === c && "chip-on")} onClick={() => setColor(c)}>{c}</button>)}</div></div>}
          {p.variants?.length > 0 && <div><p className="label !text-sm !text-ink">المقاس</p><div className="flex flex-wrap gap-1.5">{p.variants.map((v: any) => <button key={v.option_value} className={cx("chip", size === v.option_value && "chip-on")} onClick={() => setSize(v.option_value)}>{v.option_value}</button>)}</div></div>}
          <div className="rounded-2xl bg-brand-tint p-4 text-sm"><ul className="space-y-1.5">{rows.map(([k, v]) => <li key={k} className="flex justify-between"><span className="text-muted">{k}</span><b>{v}</b></li>)}</ul><div className="mt-2 flex items-baseline justify-between border-t border-line pt-2"><b>الإجمالي</b><span className="text-2xl font-extrabold text-brand-strong">{formatSyp(q.total_syp)}</span></div></div>
          <div className="flex items-center gap-3"><QtyStepper value={qty} onChange={setQty} /><button className="btn btn-primary btn-lg flex-1" onClick={add}><ShoppingCart size={18} /> {added ? "تمت الإضافة ✓" : "أضيفي للسلة"}</button></div>
          {added && <Link href="/cart" className="block text-center text-sm font-extrabold text-brand">عرض السلة ←</Link>}
          <a href={p.external_url} target="_blank" rel="noopener noreferrer" className="btn btn-outline btn-block btn-sm"><ExternalLink size={14} /> فتح بحث {d.platform.name} الحقيقي</a>
        </div>
      </div>
    </div>
  );
}

/* ───────────────────────────── buy from anywhere (paste a link) ───────────────────────────── */
export function BuyAnywhere({ initialPlatform, initialUrl }: { initialPlatform?: string; initialUrl?: string }) {
  const cfg = useConfig();
  const toast = useToast();
  const [platforms, setPlatforms] = useState<any[]>([]);
  const [platform, setPlatform] = useState(initialPlatform || "");
  const [url, setUrl] = useState(initialUrl || "");
  const [busy, setBusy] = useState(false);
  const [prev, setPrev] = useState<any>(null);
  const [manual, setManual] = useState({ name: "", price: "" });
  const [colorKey, setColorKey] = useState("");
  const [sizeKey, setSizeKey] = useState("");
  const [gi, setGi] = useState(0);
  const [qty, setQty] = useState(1);
  const [added, setAdded] = useState(false);
  const [err, setErr] = useState("");
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => { api.get("/v1/external-platforms").then((p) => { setPlatforms(p); if (!platform && p.length) setPlatform(p[0].slug); }).catch(() => {}); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const run = useCallback(async (extra: any = {}, link = url) => {
    setBusy(true); setErr(""); setAdded(false);
    try {
      const d = await api.post("/v1/external-products/preview", { url: link, ...extra });
      setPrev(d);
      if (d.platform?.slug) setPlatform(d.platform.slug);
      if (d.needs_manual_confirmation) setManual((m) => ({ ...m, name: m.name || d.product?.name || "" }));
      if (d.product?.selected) { setColorKey(d.product.selected.color); setSizeKey(d.product.selected.size); setGi(0); }
    } catch (e) { setErr(e instanceof ApiError ? e.flat : "تعذّرت المعاينة"); } finally { setBusy(false); }
  }, [url]);
  useEffect(() => { if (initialUrl) run({}, initialUrl); else input.current?.focus(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const p = prev?.product;
  const catalog = !!p?.colors?.length;
  const variant = useMemo(() => p?.variants?.find((v: any) => v.color === colorKey && v.size === sizeKey), [p, colorKey, sizeKey]);
  const color = p?.colors?.find((c: any) => c.key === colorKey);
  const quote = variant?.quote || prev?.quote;
  const gallery: string[] = color?.images?.length ? color.images : p?.gallery?.length ? p.gallery : p?.image ? [p.image] : [];

  function add() {
    if (!prev) return;
    const payload = catalog && variant
      ? { ...prev, quote, product: { ...p, image: gallery[0] || p.image, selected: { sku: variant.sku, color: variant.color, color_name: variant.color_name, size: variant.size, size_name: variant.size_name } } }
      : prev;
    addExternalGuestItem({ preview: payload, quantity: qty });
    window.dispatchEvent(new CustomEvent("wasla-cart-changed")); setAdded(true); toast("تمت الإضافة للسلة. تسجيل الدخول مطلوب فقط عند الدفع.");
  }
  const sel = platforms.find((x) => x.slug === platform);

  return (
    <div className="wrap max-w-4xl py-6 sm:py-10">
      <h1 className="text-2xl font-extrabold sm:text-3xl">اطلبي من أي موقع</h1>
      <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted">الصقي رابط منتج من SHEIN أو Trendyol أو Temu أو Noon أو Amazon. وصلة بتعملك معاينة بسعر واضح بالليرة، وتقدري تضيفيه للسلة بدون تسجيل دخول. أو <Link href="/browse" className="font-extrabold text-brand">تصفّحي داخل المنصة</Link> بدون رابط.</p>

      <div className="no-scrollbar -mx-3 mt-5 flex gap-2.5 overflow-x-auto px-3 pb-1 sm:mx-0 sm:px-0">
        {platforms.map((pl) => (
          <button key={pl.slug} onClick={() => setPlatform(pl.slug)} aria-pressed={platform === pl.slug} className={cx("flex shrink-0 items-center gap-2.5 rounded-2xl border-2 bg-white px-4 py-2.5 transition", platform === pl.slug ? "border-brand shadow-card" : "border-line hover:border-brand/50")}>
            {/* eslint-disable-next-line @next/next/no-img-element */}<img src={pl.logo} alt="" width={200} height={64} className="aspect-[200/64] h-7 w-auto rounded-md" /><span className="text-sm font-extrabold">{pl.name}</span></button>))}
      </div>

      <form className="card card-pad mt-4 flex flex-col gap-3 sm:flex-row sm:items-end" onSubmit={(e) => { e.preventDefault(); run(); }}>
        <label className="flex-1"><span className="label">رابط المنتج {sel && `من ${sel.name}`}</span><div className="relative"><Link2 size={17} className="absolute start-3.5 top-1/2 -translate-y-1/2 text-muted" /><input ref={input} className="input ltr !ps-10 text-start" type="url" required placeholder="https://…" value={url} onChange={(e) => setUrl(e.target.value)} /></div></label>
        <button className="btn btn-primary btn-lg" disabled={busy}>{busy ? "جاري المعاينة…" : "معاينة المنتج"}</button>
      </form>
      {err && <p role="alert" className="mt-3 rounded-xl bg-red-50 px-4 py-2.5 text-sm font-bold text-danger">{err}</p>}

      {prev && (
        <div className="card card-pad mt-5 grid gap-5 !rounded-3xl md:grid-cols-[minmax(0,.9fr)_minmax(0,1fr)]">
          <div className="space-y-2">
            <div className="aspect-square overflow-hidden rounded-2xl bg-brand-tint"><Img src={gallery[gi] || p.image} alt={p.name} className="size-full object-cover" /></div>
            {gallery.length > 1 && <div className="flex gap-2 overflow-x-auto">{gallery.map((g, i) => <button key={g} onClick={() => setGi(i)} className={cx("size-14 shrink-0 overflow-hidden rounded-xl border-2", i === gi ? "border-brand" : "border-transparent opacity-70")}><Img src={g} alt="" className="size-full object-cover" /></button>)}</div>}
          </div>
          <div className="space-y-4">
            <div><span className="badge badge-brand">{prev.platform?.name || "متجر خارجي"}</span><h2 className="mt-1.5 text-lg font-extrabold leading-snug">{p.name}</h2><p className="mt-1 text-xs leading-relaxed text-muted">{prev.message}</p></div>

            {catalog && <>
              <div><p className="label !text-sm !text-ink">اللون: <b className="text-brand">{color?.name}</b></p><div className="flex flex-wrap gap-2">{p.colors.map((c: any) => <button key={c.key} onClick={() => { setColorKey(c.key); setGi(0); }} title={c.name} className={cx("size-14 overflow-hidden rounded-2xl border-2 bg-white p-0.5", colorKey === c.key ? "border-brand" : "border-line")}><Img src={c.thumbnail} alt={c.name} className="size-full rounded-xl object-cover" /></button>)}</div></div>
              <div><p className="label !text-sm !text-ink">المقاس</p><div className="flex flex-wrap gap-1.5">{p.sizes.map((s: any) => <button key={s.key} className={cx("chip", sizeKey === s.key && "chip-on")} onClick={() => setSizeKey(s.key)}>{s.name}</button>)}</div></div>
            </>}

            {prev.needs_manual_confirmation && (
              <div className="space-y-2.5 rounded-2xl bg-amber-50 p-4 ring-1 ring-amber-200">
                <a href={url} target="_blank" rel="noopener noreferrer" className="btn btn-sm bg-white text-amber-900 ring-1 ring-amber-300"><ExternalLink size={14} /> فتح صفحة المنتج بالموقع الأصلي</a>
                <label><span className="label">اسم المنتج (كما هو بالموقع)</span><input className="input" value={manual.name} onChange={(e) => setManual({ ...manual, name: e.target.value })} /></label>
                <label><span className="label">السعر الحقيقي ({prev.platform?.currency || "USD"})</span><input className="input" type="number" min={0} step="0.01" placeholder="مثال: 25.00" value={manual.price} onChange={(e) => setManual({ ...manual, price: e.target.value })} /></label>
                <button className="btn btn-primary btn-sm" disabled={busy || !manual.price} onClick={() => run({ manual_name: manual.name || undefined, manual_price: Number(manual.price) })}>تأكيد السعر وتحديث المعاينة</button>
              </div>)}

            <div className="rounded-2xl bg-brand-tint p-4 text-sm"><ul className="space-y-1.5">
              <li className="flex justify-between"><span className="text-muted">سعر المتجر الأصلي</span><b>{quote.original_price} {quote.original_currency}</b></li>
              <li className="flex justify-between"><span className="text-muted">سعر وصلة</span><b>{formatSyp(quote.wasla_price_syp)}</b></li>
              <li className="flex justify-between"><span className="text-muted">الشحن</span><b>{formatSyp(quote.shipping_syp)}</b></li>
              <li className="flex justify-between"><span className="text-muted">رسوم الخدمة</span><b>{formatSyp(quote.service_fee_syp)}</b></li></ul>
              <div className="mt-2 flex items-baseline justify-between border-t border-line pt-2"><b>الإجمالي</b><span className="text-2xl font-extrabold text-brand-strong">{formatSyp(quote.total_syp)}</span></div></div>
            <div className="flex items-center gap-3"><QtyStepper value={qty} onChange={setQty} /><button className="btn btn-primary btn-lg flex-1" onClick={add}><ShoppingCart size={18} /> {added ? "تمت الإضافة ✓" : "أضيفي للسلة"}</button></div>
            {added && <Link href="/cart" className="block text-center text-sm font-extrabold text-brand">عرض السلة ←</Link>}
          </div>
        </div>
      )}
    </div>
  );
}
