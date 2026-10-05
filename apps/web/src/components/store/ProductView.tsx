"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronLeft, ChevronRight, Heart, MessageCircleQuestion, Minus, Plus, RotateCcw, Share2, ShieldCheck, Store, Truck, ZoomIn } from "lucide-react";
import { api, errMsg, toForm } from "@/lib/api";
import { addLocalToCart } from "@/lib/cart";
import { cx, dateAr, isPlaceholderSize, sortSizes, timeAgo } from "@/lib/format";
import { trackProductView } from "@/lib/local";
import { useWishlist } from "@/lib/wishlist";
import { useAuth, useConfig, useToast } from "@/components/providers";
import { EmptyState, Img, PageLoader, QtyStepper, RatingInput, Stars } from "@/components/ui";
import { ProductCard } from "./ProductCard";
import { SizeGuide } from "./SizeGuide";

type V = { id: number; sku?: string; price: number; sale_price?: number | null; stock_qty: number; option_name?: string; option_value?: string; metadata?: any };

export function ProductView({ id }: { id: number | string }) {
  const router = useRouter();
  const cfg = useConfig();
  const { user } = useAuth();
  const toast = useToast();
  const wl = useWishlist();
  const [p, setP] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [colorKey, setColorKey] = useState("");
  const [sizeKey, setSizeKey] = useState("");
  const [variantId, setVariantId] = useState<number | null>(null);
  const [gi, setGi] = useState(0);
  const [qty, setQty] = useState(1);
  const [busy, setBusy] = useState(false);
  const [added, setAdded] = useState(false);
  const [related, setRelated] = useState<any[]>([]);
  const [questions, setQuestions] = useState<any[]>([]);
  const [qText, setQText] = useState("");
  const [following, setFollowing] = useState(false);
  const [zoom, setZoom] = useState<{ x: number; y: number } | null>(null);
  const touchX = useRef<number | null>(null);

  // reviews
  const [reviews, setReviews] = useState<any[]>([]);
  const [rSort, setRSort] = useState<"newest" | "highest">("newest");
  const [rSummary, setRSummary] = useState({ average: 0, count: 0 });
  const [rewards, setRewards] = useState({ text_syp: 500, with_photo_syp: 1000 });
  const [canReview, setCanReview] = useState<number | null>(null);
  const [rForm, setRForm] = useState<{ open: boolean; rating: number; body: string; fit: string; images: File[]; busy: boolean }>({ open: false, rating: 5, body: "", fit: "", images: [], busy: false });

  const loadReviews = useCallback(async (sort = rSort) => {
    try {
      const d = await api.get(`/v1/products/${id}/reviews`, { sort });
      setRSummary(d.summary); setRewards(d.rewards || rewards); setCanReview(d.can_review ? d.reviewable_order_item_id : null);
      setReviews(d.reviews?.data || []);
    } catch { setReviews([]); }
  }, [id, rSort]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    let alive = true;
    setLoading(true);
    api.get(`/products/${id}`).then((data) => {
      if (!alive) return;
      setP(data); trackProductView(data.id);
      api.post(`/v1/products/${id}/view`).catch(() => {});
      api.get(`/v1/products/${id}/similar`, { limit: 8 }).then((d) => alive && setRelated(d.data || [])).catch(() => {});
      api.get(`/v1/products/${id}/questions`).then((d) => alive && setQuestions(d.questions || [])).catch(() => {});
      const vs: V[] = data.variants || [];
      const pref = vs.find((v) => v.stock_qty > 0) || vs[0];
      if (pref) { setVariantId(pref.id); setColorKey(pref.metadata?.color_key || ""); setSizeKey(pref.metadata?.size_key || pref.metadata?.size || ""); }
    }).catch(() => alive && setP(null)).finally(() => alive && setLoading(false));
    loadReviews();
    return () => { alive = false; };
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (user && p?.vendor?.id) api.get(`/v1/stores/${p.vendor.id}/follow-status`).then((d) => setFollowing(!!d.following)).catch(() => {});
  }, [user, p?.vendor?.id]);

  const variants: V[] = useMemo(() => p?.variants || [], [p]);
  const colors = useMemo(() => {
    const m = new Map<string, any>();
    (p?.images || []).forEach((im: any) => { if (im.color_key && !m.has(im.color_key)) m.set(im.color_key, { key: im.color_key, name: im.color_name || im.color_key, thumb: im.url || im.path, hex: null }); });
    variants.forEach((v) => {
      const md = v.metadata || {};
      if (!md.color_key) return;
      const ex = m.get(md.color_key) || { key: md.color_key, name: md.color_name || md.color_key, thumb: md.images?.[0] || null, hex: md.color_hex || null };
      ex.hex = ex.hex || md.color_hex || null; ex.name = md.color_name || ex.name;
      m.set(md.color_key, ex);
    });
    return [...m.values()];
  }, [p, variants]);

  /* sizes are dynamic per colour: only the sizes this colour is sold in are listed (out-of-stock ones are struck through) */
  const sizes = useMemo(() => {
    const inColor = colors.length && colorKey ? variants.filter((v) => v.metadata?.color_key === colorKey) : variants;
    const map = new Map<string, { key: string; name: string; available: boolean; price: number }>();
    inColor.forEach((v) => {
      const md = v.metadata || {};
      const key = md.size_key || md.size; const name = md.size || key;
      if (!key || isPlaceholderSize(name) || isPlaceholderSize(key)) return;
      const price = Number(v.sale_price || v.price);
      const ex = map.get(key);
      if (!ex) map.set(key, { key, name, available: v.stock_qty > 0, price });
      else { ex.available = ex.available || v.stock_qty > 0; ex.price = Math.min(ex.price, price); }
    });
    return sortSizes([...map.values()], (s) => s.name);
  }, [variants, colorKey, colors.length]);
  const sizePrices = new Set(sizes.map((s) => s.price));

  const optionGroups = useMemo(() => {
    if (colors.length) return [];
    const g: Record<string, V[]> = {};
    variants.forEach((v) => { (g[v.option_name || "الخيار"] ||= []).push(v); });
    return Object.entries(g).map(([name, vs]) => ({ name, vs }));
  }, [colors, variants]);

  const variantFor = (c: string, s: string) => variants.find((v) => v.metadata?.color_key === c && (v.metadata?.size_key === s || v.metadata?.size === s)) || null;
  const selected: V | null = useMemo(() => {
    if (colors.length && colorKey && sizeKey) { const m = variantFor(colorKey, sizeKey); if (m) return m; }
    if (colors.length && colorKey && !sizes.length) return variants.find((v) => v.metadata?.color_key === colorKey) || null;
    return variants.find((v) => v.id === variantId) || null;
  }, [colors, colorKey, sizeKey, sizes, variants, variantId]); // eslint-disable-line react-hooks/exhaustive-deps

  function pickColor(key: string) {
    setColorKey(key); setGi(0);
    const sz = variants.filter((v) => v.metadata?.color_key === key).map((v) => v.metadata?.size_key || v.metadata?.size).filter((s) => s && !isPlaceholderSize(s));
    const next = sz.includes(sizeKey) ? sizeKey : sz[0] || "";
    setSizeKey(next);
    const m = (next ? variantFor(key, next) : null) || variants.find((v) => v.metadata?.color_key === key);
    if (m) setVariantId(m.id);
  }

  const gallery: string[] = useMemo(() => {
    const byColor = (p?.images || []).filter((i: any) => i.color_key === colorKey).map((i: any) => i.url || i.path);
    if (byColor.length) return byColor;
    const meta = selected?.metadata?.images;
    if (meta?.length) return meta;
    return p?.image ? [p.image] : [];
  }, [p, colorKey, selected]);

  const src = selected || p;
  const kind = p?.pricing_kind || "product";
  const base = src ? Number(src.price) : 0;
  const now = src ? Number(src.sale_price || src.price) : 0;
  const onSale = !!src?.sale_price && Number(src.sale_price) < Number(src.price);
  const pct = onSale ? Math.round((1 - now / base) * 100) : 0;
  const stock = selected ? Number(selected.stock_qty) : variants.reduce((s, v) => s + Number(v.stock_qty), 0) || 1;
  const out = selected ? selected.stock_qty <= 0 : false;
  const lowStock = !out && stock > 0 && stock <= 5;

  async function add(goCheckout = false) {
    if (out || !p) return;
    if (variants.length && !selected) { toast("اختاري اللون والمقاس أولاً", "err"); return; }
    setBusy(true);
    try {
      await addLocalToCart({ product: p, variant: selected, quantity: qty });
      setAdded(true); setTimeout(() => setAdded(false), 2400);
      if (goCheckout) router.push("/cart"); else toast("تمت الإضافة إلى السلة");
    } catch (e) { toast(errMsg(e, "تعذّر إضافة المنتج"), "err"); } finally { setBusy(false); }
  }

  async function heart() {
    if (!user) return router.push(`/login?redirect=${encodeURIComponent(`/product/${id}`)}`);
    try { const on = await wl.toggle(Number(id)); toast(on ? "أُضيف للمفضلة" : "أُزيل من المفضلة", "info"); } catch { toast("تعذّر تحديث المفضلة", "err"); }
  }
  async function share() {
    const url = window.location.href;
    try { if (navigator.share) await navigator.share({ title: p.name, url }); else { await navigator.clipboard.writeText(url); toast("تم نسخ الرابط", "info"); } } catch { /* cancelled */ }
  }
  async function follow() {
    if (!user) return router.push(`/login?redirect=${encodeURIComponent(`/product/${id}`)}`);
    try { if (following) await api.delete(`/v1/stores/${p.vendor.id}/follow`); else await api.post(`/v1/stores/${p.vendor.id}/follow`); setFollowing(!following); } catch { /* ignore */ }
  }
  async function ask() {
    if (qText.trim().length < 5) return toast("السؤال قصير جداً", "err");
    try { const d = await api.post(`/v1/products/${id}/questions`, { question: qText.trim() }); toast(d.message); setQText(""); } catch (e) { toast(errMsg(e), "err"); }
  }
  async function submitReview() {
    if (!canReview) return;
    if (!rForm.body.trim() && !rForm.images.length) return toast("اكتبي تعليقاً أو ارفعي صورة", "err");
    setRForm((f) => ({ ...f, busy: true }));
    try {
      const d = await api.post("/v1/reviews", toForm({ order_item_id: canReview, rating: rForm.rating, body: rForm.body.trim(), fit_feedback: rForm.fit, images: rForm.images }));
      toast(d.message); setRForm({ open: false, rating: 5, body: "", fit: "", images: [], busy: false }); loadReviews();
    } catch (e) { toast(errMsg(e), "err"); setRForm((f) => ({ ...f, busy: false })); }
  }

  const swipe = (dx: number) => { if (Math.abs(dx) < 45 || gallery.length < 2) return; setGi((i) => (dx < 0 ? Math.min(gallery.length - 1, i + 1) : Math.max(0, i - 1))); };

  if (loading) return <PageLoader text="جاري تحميل المنتج…" />;
  if (!p) return <div className="wrap py-10"><EmptyState icon="😕" title="المنتج غير موجود" text="ربما أُزيل أو تغيّر الرابط." action={<Link href="/shop" className="btn btn-primary">العودة للمتجر</Link>} /></div>;

  const specRows = (p.specs || []).filter((r: any) => r.label || r.value);
  if (selected?.sku && !specRows.some((r: any) => String(r.label).toUpperCase() === "SKU")) specRows.push({ label: "SKU", value: selected.sku });
  const showGuide = sizes.length > 0 || !!p.size_chart?.rows?.length;
  const priceTxt = cfg.money(now, kind);
  const jsonLd = {
    "@context": "https://schema.org", "@type": "Product", name: p.name, image: gallery, description: p.description || p.name, sku: selected?.sku,
    brand: p.brand ? { "@type": "Brand", name: p.brand.name } : undefined,
    offers: { "@type": "Offer", priceCurrency: "SYP", price: cfg.syp(now, kind), availability: out ? "https://schema.org/OutOfStock" : "https://schema.org/InStock" },
    aggregateRating: p.total_reviews ? { "@type": "AggregateRating", ratingValue: p.rating, reviewCount: p.total_reviews } : undefined,
  };

  return (
    <div className="wrap pb-28 pt-4 lg:pb-10">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <nav className="mb-3 flex flex-wrap items-center gap-1.5 text-xs font-bold text-muted" aria-label="مسار التنقل">
        <Link href="/" className="hover:text-brand">الرئيسية</Link><span>/</span><Link href="/shop" className="hover:text-brand">المتجر</Link>
        {p.category?.parent && <><span>/</span><Link href={`/shop?category_id=${p.category.parent.id}`} className="hover:text-brand">{p.category.parent.name}</Link></>}
        {p.category && <><span>/</span><Link href={`/shop?category_id=${p.category.id}`} className="hover:text-brand">{p.category.name}</Link></>}
      </nav>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-5 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        {/* gallery */}
        <div className="flex flex-col-reverse gap-3 sm:flex-row-reverse lg:sticky lg:top-24 lg:self-start">
          {gallery.length > 1 && (
            <div className="no-scrollbar flex gap-2 overflow-x-auto sm:max-h-[34rem] sm:flex-col sm:overflow-y-auto">
              {gallery.map((g, i) => (
                <button key={g + i} onClick={() => setGi(i)} aria-label={`صورة ${i + 1}`} className={cx("size-16 shrink-0 overflow-hidden rounded-xl border-2 bg-white transition sm:size-[4.5rem]", i === gi ? "border-brand shadow" : "border-transparent opacity-70 hover:opacity-100")}>
                  <Img src={g} alt="" className="size-full object-cover" />
                </button>
              ))}
            </div>
          )}
          <div className="card relative flex-1 select-none overflow-hidden !rounded-3xl bg-white"
            onTouchStart={(e) => { touchX.current = e.changedTouches[0].clientX; }} onTouchEnd={(e) => touchX.current != null && swipe(e.changedTouches[0].clientX - touchX.current)}
            onMouseMove={(e) => { const r = e.currentTarget.getBoundingClientRect(); setZoom({ x: ((e.clientX - r.left) / r.width) * 100, y: ((e.clientY - r.top) / r.height) * 100 }); }}
            onMouseLeave={() => setZoom(null)}>
            <div className="aspect-[5/4] max-h-[44vh] sm:aspect-square sm:max-h-none lg:aspect-[4/5]">
              <Img src={gallery[gi]} alt={p.name} loading="eager" draggable={false} className={cx("size-full transition duration-200", String(gallery[gi] || "").includes("/products/dj/") ? "object-contain p-3" : "object-cover")}
                style={zoom ? { transform: "scale(1.9)", transformOrigin: `${zoom.x}% ${zoom.y}%` } : undefined} fallback="🛍️" />
            </div>
            {onSale && <span className="badge absolute start-3 top-3 bg-rose-600 !px-3 !py-1 text-sm text-white shadow">-{pct}%</span>}
            <span className="pointer-events-none absolute end-3 top-3 hidden rounded-full bg-black/45 p-2 text-white lg:block"><ZoomIn size={16} /></span>
            {gallery.length > 1 && (<>
              <button aria-label="التالي" onClick={() => setGi((i) => Math.max(0, i - 1))} className="absolute start-2 top-1/2 hidden size-9 -translate-y-1/2 place-items-center rounded-full bg-white/90 shadow sm:grid"><ChevronLeft size={18} /></button>
              <button aria-label="السابق" onClick={() => setGi((i) => Math.min(gallery.length - 1, i + 1))} className="absolute end-2 top-1/2 hidden size-9 -translate-y-1/2 place-items-center rounded-full bg-white/90 shadow sm:grid"><ChevronRight size={18} /></button>
              <div className="absolute inset-x-0 bottom-3 flex justify-center gap-1.5">{gallery.map((_, i) => <span key={i} className={cx("h-1.5 rounded-full bg-white/90 shadow transition-all", i === gi ? "w-5 bg-brand" : "w-1.5")} />)}</div>
            </>)}
          </div>
        </div>

        {/* buy panel */}
        <div className="card card-pad !rounded-3xl">
          <div className="mb-2 flex items-center justify-between gap-2">
            {p.brand ? <Link href={`/shop?brand_id=${p.brand.id}`} className="badge badge-brand !px-3 !py-1 text-xs">{p.brand.name}</Link> : <span />}
            <div className="flex gap-1.5">
              <button onClick={heart} aria-pressed={wl.has(Number(id))} className={cx("btn btn-sm", wl.has(Number(id)) ? "btn-soft" : "btn-outline")}><Heart size={15} className={cx(wl.has(Number(id)) && "fill-rose-500 stroke-rose-500")} /> {wl.has(Number(id)) ? "محفوظ" : "مفضلة"}</button>
              <button onClick={share} className="btn btn-outline btn-sm"><Share2 size={15} /> مشاركة</button>
            </div>
          </div>
          <h1 className="text-xl font-extrabold leading-snug sm:text-2xl">{p.name}</h1>
          {selected?.sku && <p className="ltr mt-1 text-start text-xs text-muted">SKU: {selected.sku}</p>}
          {p.total_reviews > 0 && <a href="#reviews" className="mt-2 flex items-center gap-2 text-sm font-bold"><Stars value={rSummary.average || p.rating} size={16} /><span>{Number(rSummary.average || p.rating).toFixed(1)}</span><span className="text-muted">· {rSummary.count || p.total_reviews} تقييم</span></a>}

          <div className="mt-4 flex flex-wrap items-baseline gap-3 rounded-2xl bg-brand-tint px-4 py-3">
            <span className={cx("text-3xl font-extrabold", onSale ? "text-rose-600" : "text-brand-strong")}>{priceTxt}</span>
            {onSale && <span className="price-old text-base font-bold">{cfg.money(base, kind)}</span>}
            {onSale && <span className="badge bg-rose-100 text-rose-700">وفّري {cfg.money(base - now, kind)}</span>}
          </div>
          <p className="mt-2.5 flex flex-wrap items-center gap-3 text-sm font-bold">
            <span className={cx("inline-flex items-center gap-1.5", out ? "text-danger" : "text-success")}><span className={cx("size-2 rounded-full", out ? "bg-danger" : "bg-success")} />{out ? "غير متوفر" : lowStock ? `آخر ${stock} قطع!` : "متوفر"}</span>
            {p.fast_delivery && <span className="inline-flex items-center gap-1 text-brand"><Truck size={15} /> توصيل سريع</span>}
          </p>

          {colors.length > 1 && (
            <div className="mt-5">
              <p className="label !mb-2 !text-sm !text-ink">اللون: <b className="text-brand">{colors.find((c) => c.key === colorKey)?.name}</b></p>
              <div className="flex flex-wrap gap-2">
                {colors.map((c) => (
                  <button key={c.key} onClick={() => pickColor(c.key)} title={c.name} aria-pressed={colorKey === c.key} className={cx("size-14 overflow-hidden rounded-2xl border-2 bg-white p-0.5 transition", colorKey === c.key ? "border-brand shadow-[0_0_0_3px_rgb(var(--ring)/.18)]" : "border-line hover:border-brand/60")}>
                    {c.thumb ? <Img src={c.thumb} alt={c.name} className="size-full rounded-[0.8rem] object-cover" /> : <span className="block size-full rounded-[0.8rem]" style={{ background: c.hex || "#ccc" }} />}
                  </button>
                ))}
              </div>
            </div>
          )}

          {sizes.length > 0 ? (
            <div className="mt-5">
              <div className="mb-2 flex items-center justify-between"><p className="text-sm font-extrabold">المقاس</p>{showGuide && <a href="#size-guide" className="flex items-center gap-1 text-xs font-extrabold text-brand underline-offset-2 hover:underline">دليل المقاسات</a>}</div>
              <div className="flex flex-wrap gap-2">
                {sizes.map((s) => (
                  <button key={s.key} disabled={!s.available} onClick={() => { setSizeKey(s.key); const m = variantFor(colorKey, s.key); if (m) setVariantId(m.id); }} aria-pressed={sizeKey === s.key}
                    className={cx("min-w-12 rounded-xl border-2 px-3.5 py-2 text-sm font-extrabold transition", sizeKey === s.key ? "border-brand bg-brand text-white" : "border-line bg-white hover:border-brand", !s.available && "cursor-not-allowed border-dashed bg-slate-50 text-slate-300 line-through hover:border-line")} title={s.available ? undefined : "نفد هذا المقاس بهذا اللون"}>
                    {s.name}
                    {sizePrices.size > 1 && <small className={cx("block text-[10px] font-bold leading-tight", sizeKey === s.key ? "text-white/80" : "text-muted")}>{cfg.money(s.price, kind)}</small>}
                  </button>
                ))}
              </div>
            </div>
          ) : optionGroups.map((g) => (
            <div key={g.name} className="mt-5"><p className="mb-2 text-sm font-extrabold">{g.name}</p>
              <div className="flex flex-wrap gap-2">{g.vs.map((v) => (
                <button key={v.id} disabled={v.stock_qty <= 0} onClick={() => setVariantId(v.id)} className={cx("rounded-xl border-2 px-3.5 py-2 text-sm font-extrabold transition", variantId === v.id ? "border-brand bg-brand text-white" : "border-line bg-white hover:border-brand", v.stock_qty <= 0 && "opacity-40")}>{v.option_value}</button>))}</div></div>
          ))}

          <div className="mt-5 flex items-center gap-3"><p className="text-sm font-extrabold">الكمية</p><QtyStepper value={qty} onChange={setQty} max={Math.max(1, Math.min(20, stock))} /></div>

          <div className="mt-6 hidden gap-2.5 lg:flex">
            <button onClick={() => add(false)} disabled={busy || out} className="btn btn-cta btn-lg flex-1">{out ? "غير متوفر" : added ? <><Check size={18} /> تمت الإضافة</> : busy ? "جاري الإضافة…" : "أضف إلى السلة"}</button>
            <button onClick={() => add(true)} disabled={busy || out} className="btn btn-outline btn-lg">اشتري الآن</button>
          </div>

          <ul className="mt-5 grid gap-2 text-[13px] sm:grid-cols-2">
            <li className="flex items-center gap-2 rounded-xl bg-brand-tint px-3 py-2.5 font-bold"><RotateCcw size={16} className="text-brand" /> {p.return_policy?.label || p.return_policy_label}</li>
            <li className="flex items-center gap-2 rounded-xl bg-brand-tint px-3 py-2.5 font-bold"><ShieldCheck size={16} className="text-brand" /> دفع آمن · شام كاش، الهرم، الفؤاد</li>
          </ul>
        </div>
      </div>

      {/* details */}
      <div className="mt-6 grid grid-cols-[minmax(0,1fr)] gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="space-y-5">
          {p.description && <section className="card card-pad"><h2 className="mb-2 text-lg font-extrabold">وصف المنتج</h2><p className="whitespace-pre-line text-sm leading-7 text-ink/85">{p.description}</p></section>}
          {specRows.length > 0 && (
            <section className="card card-pad"><h2 className="mb-3 text-lg font-extrabold">تفاصيل المنتج</h2>
              <table className="w-full text-sm"><tbody>{specRows.map((r: any, i: number) => <tr key={i} className="border-b border-line/70 last:border-0"><th className="w-2/5 py-2 pe-3 text-start font-bold text-muted">{r.label}</th><td className="py-2 font-semibold">{r.value}</td></tr>)}</tbody></table></section>
          )}
          {showGuide && <SizeGuide chart={p.size_chart} onSuggest={(s) => { const m = sizes.find((x) => String(x.name).toUpperCase() === s.toUpperCase() && x.available); if (m) { setSizeKey(m.key); const v = variantFor(colorKey, m.key); if (v) setVariantId(v.id); toast(`اخترنا لكِ المقاس ${s}`, "info"); } }} />}
        </div>
        <div className="space-y-5">
          {p.vendor && (
            <section className="card card-pad flex items-center gap-3">
              <span className="grid size-12 place-items-center rounded-2xl bg-brand-soft text-brand"><Store size={22} /></span>
              <div className="min-w-0 flex-1"><p className="text-xs font-bold text-muted">المتجر البائع</p><Link href={`/stores/${p.vendor.id}`} className="block truncate font-extrabold hover:text-brand">{p.vendor.store_name}</Link></div>
              <button onClick={follow} className={cx("btn btn-sm", following ? "btn-soft" : "btn-primary")}>{following ? "أتابع ✓" : "متابعة"}</button>
            </section>
          )}
          <section className="card card-pad"><h2 className="mb-2 text-lg font-extrabold">الشحن والإرجاع</h2>
            <ul className="space-y-2 text-sm"><li className="flex gap-2"><Truck size={17} className="mt-0.5 shrink-0 text-brand" /> الشحن حسب مدينة التوصيل — تظهر التكلفة عند الدفع.</li>
              {p.fast_delivery && <li className="flex gap-2"><Truck size={17} className="mt-0.5 shrink-0 text-brand" /> توصيل سريع متاح لهذا المنتج.</li>}
              <li className="flex gap-2"><RotateCcw size={17} className="mt-0.5 shrink-0 text-brand" /> {p.return_policy?.label || "سياسة الإرجاع حسب إعدادات المنتج."}</li></ul></section>

          <section id="qa" className="card card-pad scroll-mt-28">
            <h2 className="mb-3 flex items-center gap-2 text-lg font-extrabold"><MessageCircleQuestion size={20} className="text-brand" /> أسئلة وأجوبة</h2>
            {!questions.length ? <p className="rounded-xl bg-brand-tint p-4 text-center text-sm text-muted">ما في أسئلة مجابة بعد.</p> : (
              <ul className="space-y-3">{questions.map((q) => <li key={q.id} className="rounded-xl bg-brand-tint p-3.5 text-sm"><p className="font-extrabold">س: {q.question}</p><p className="mt-1 text-ink/80">ج: {q.answer}</p></li>)}</ul>)}
            {user ? (
              <div className="mt-3 space-y-2"><textarea className="textarea !min-h-16" rows={2} maxLength={1000} placeholder="اكتبي سؤالك عن المنتج…" value={qText} onChange={(e) => setQText(e.target.value)} /><button className="btn btn-primary btn-sm" onClick={ask}>إرسال السؤال</button></div>
            ) : <p className="mt-3 text-sm text-muted"><Link className="font-extrabold text-brand" href={`/login?redirect=/product/${id}`}>سجّلي دخولك</Link> لتطرحي سؤالاً.</p>}
          </section>
        </div>
      </div>

      {/* reviews */}
      <section id="reviews" className="card card-pad mt-6 scroll-mt-28">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-4">
            <div className="grid size-16 place-items-center rounded-2xl bg-brand-soft"><b className="text-2xl text-brand-strong">{Number(rSummary.average || p.rating || 0).toFixed(1)}</b></div>
            <div><h2 className="text-lg font-extrabold">آراء الواصلين</h2><Stars value={rSummary.average || p.rating} size={17} /><p className="text-xs text-muted">{rSummary.count || p.total_reviews} تقييم</p></div>
          </div>
          <div className="flex gap-1.5">{(["newest", "highest"] as const).map((s) => <button key={s} className={cx("chip", rSort === s && "chip-on")} onClick={() => { setRSort(s); loadReviews(s); }}>{s === "newest" ? "الأحدث" : "الأعلى تقييماً"}</button>)}</div>
        </div>
        {!reviews.length ? <p className="rounded-xl bg-brand-tint p-5 text-center text-sm text-muted">لا توجد تقييمات بعد — كوني أول واصِلة تقيّم!</p> : (
          <ul className="grid gap-3 md:grid-cols-2">
            {reviews.map((r) => (
              <li key={r.id} className="flex gap-3 rounded-2xl border border-line bg-white p-4">
                <span className="grid size-10 shrink-0 place-items-center rounded-full bg-brand text-sm font-extrabold text-white">{r.avatar_letter}</span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2"><Stars value={r.rating} size={14} /><span className="ltr text-xs text-muted">{r.masked_identity}</span></div>
                  {r.fit_label && <span className="badge badge-info mt-1.5">{r.fit_label}</span>}
                  {r.body && <p className="mt-1.5 text-sm leading-relaxed">«{r.body}»</p>}
                  {r.image_urls?.length > 0 && <div className="mt-2 flex gap-2">{r.image_urls.map((u: string) => <a key={u} href={u} target="_blank" rel="noreferrer"><Img src={u} alt="صورة التقييم" className="size-16 rounded-xl object-cover" /></a>)}</div>}
                  {r.video_url && <video src={r.video_url} controls className="mt-2 max-h-48 rounded-xl" />}
                  <p className="mt-1.5 text-[11px] text-muted">{timeAgo(r.created_at)}</p>
                </div>
              </li>
            ))}
          </ul>
        )}
        {canReview && !rForm.open && <button className="btn btn-primary mt-4" onClick={() => setRForm((f) => ({ ...f, open: true }))}>أضيفي تقييمك</button>}
        {rForm.open && (
          <div className="mt-4 space-y-3 rounded-2xl bg-brand-tint p-4">
            <h3 className="font-extrabold">أضيفي تقييمك</h3>
            <p className="text-xs font-bold text-brand-strong">مكافأة: {rewards.text_syp.toLocaleString("en-US")} ل.س للنص · {rewards.with_photo_syp.toLocaleString("en-US")} ل.س مع صورة — تُضاف لرصيدك.</p>
            <RatingInput value={rForm.rating} onChange={(n) => setRForm((f) => ({ ...f, rating: n }))} />
            <div className="flex flex-wrap gap-1.5">{[["too_small", "ضيق"], ["perfect", "مناسب"], ["too_large", "واسع"]].map(([k, l]) => <button key={k} className={cx("chip", rForm.fit === k && "chip-on")} onClick={() => setRForm((f) => ({ ...f, fit: f.fit === k ? "" : k }))}>{l}</button>)}</div>
            <textarea className="textarea" rows={3} maxLength={2000} placeholder="اكتبي رأيك بالمنتج…" value={rForm.body} onChange={(e) => setRForm((f) => ({ ...f, body: e.target.value }))} />
            <input type="file" accept="image/*" multiple className="input" onChange={(e) => setRForm((f) => ({ ...f, images: Array.from(e.target.files || []).slice(0, 5) }))} />
            <div className="flex gap-2"><button className="btn btn-primary" disabled={rForm.busy} onClick={submitReview}>{rForm.busy ? "جاري النشر…" : "نشر التقييم"}</button><button className="btn btn-ghost" onClick={() => setRForm((f) => ({ ...f, open: false }))}>إلغاء</button></div>
          </div>
        )}
      </section>

      {related.length > 0 && (
        <section className="mt-8"><h2 className="h-title mb-3">منتجات مشابهة</h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">{related.map((r) => <ProductCard key={r.id} product={r} compare />)}</div></section>
      )}

      {/* mobile sticky buy bar */}
      <div className="fixed inset-x-0 bottom-[calc(5.2rem+env(safe-area-inset-bottom))] z-40 border-t border-line bg-white/95 px-3 py-2.5 shadow-[0_-10px_30px_-18px_rgba(0,0,0,.5)] backdrop-blur lg:hidden">
        <div className="mx-auto flex max-w-xl items-center gap-3">
          <div className="min-w-0 shrink-0 leading-tight"><p className="text-[11px] font-bold text-muted">السعر{selected?.metadata?.size ? ` · ${selected.metadata.size}` : ""}</p><p className={cx("whitespace-nowrap text-lg font-extrabold", onSale ? "text-rose-600" : "text-brand-strong")}>{priceTxt}{onSale && <s className="ms-1.5 text-[11px] font-bold text-muted">{cfg.money(base, kind)}</s>}</p></div>
          <button onClick={() => add(false)} disabled={busy || out} className="btn btn-cta btn-lg min-w-0 flex-1 !px-3">{out ? "غير متوفر" : added ? "تمت الإضافة ✓" : busy ? "…" : "أضف إلى السلة"}</button>
        </div>
      </div>
    </div>
  );
}
