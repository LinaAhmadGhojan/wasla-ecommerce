"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Bike, Clock, Flame, Heart, MapPin, Package, PackageCheck, Plus, Search, ShoppingBag, SlidersHorizontal, Star, Truck, X } from "lucide-react";
import { api, ApiError, errMsg, toForm } from "@/lib/api";
import { addExpressGuestItem, clearGuestWhere } from "@/lib/local";
import { cx, formatSyp, GOVERNORATES } from "@/lib/format";
import { useAuth, useToast } from "@/components/providers";
import { EmptyState, Field, Img, Modal, PageLoader, QtyStepper, RatingInput, Skeleton, Stars, Stepper, Tabs } from "@/components/ui";

import { useCartLines } from "./CartView";

/* ───────────────────────────── shared cards ───────────────────────────── */
export function DishCard({ item }: { item: any }) {
  return (
    <Link href={`/express/items/${item.id}`} className="card group flex flex-col overflow-hidden transition hover:-translate-y-0.5 hover:shadow-pop">
      <div className="relative aspect-[4/3] overflow-hidden bg-brand-tint">
        <Img src={item.image} alt={item.name} className="size-full object-cover transition duration-500 group-hover:scale-105" fallback="🍽️" />
        {item.offer && <span className="badge absolute start-2 top-2 bg-rose-600 text-white"><Flame size={11} /> عرض</span>}
        <span className="badge absolute bottom-2 start-2 bg-white/90 text-ink"><Clock size={11} /> {item.eta}</span>
      </div>
      <div className="flex flex-1 flex-col gap-1 p-3">
        <h3 className="line-clamp-1 font-extrabold">{item.name}</h3>
        <p className="line-clamp-1 text-xs text-muted">{item.store}{item.cuisine ? ` · ${item.cuisine}` : ""}</p>
        <div className="mt-auto flex items-center justify-between pt-1.5">
          <span><b className="text-brand-strong">{item.price}</b>{item.oldPrice && <s className="ms-1.5 text-xs text-muted">{item.oldPrice}</s>}</span>
          <span className="flex items-center gap-0.5 text-xs font-extrabold text-amber-600"><Star size={12} fill="currentColor" /> {item.rating}</span>
        </div>
      </div>
    </Link>
  );
}

export function StoreCard({ s }: { s: any }) {
  return (
    <Link href={`/express/stores/${s.id}`} className="card group flex w-64 shrink-0 flex-col overflow-hidden transition hover:-translate-y-0.5 hover:shadow-pop sm:w-auto">
      <div className="relative aspect-[16/9] overflow-hidden bg-brand-tint"><Img src={s.image} alt={s.name} className="size-full object-cover transition duration-500 group-hover:scale-105" fallback="🏪" />
        {s.is_featured && <span className="badge absolute start-2 top-2 bg-amber-400 text-amber-950">مميّز</span>}</div>
      <div className="space-y-1 p-3"><div className="flex items-center justify-between gap-2"><h3 className="line-clamp-1 font-extrabold">{s.name}</h3><span className="flex items-center gap-0.5 text-xs font-extrabold text-amber-600"><Star size={12} fill="currentColor" /> {s.rating}</span></div>
        <p className="text-xs text-muted">{s.cuisine} · <Clock size={11} className="inline" /> {s.eta}</p>
        <p className="text-xs font-bold text-brand-strong"><Bike size={12} className="inline" /> توصيل {formatSyp(s.delivery_fee_syp)}</p></div>
    </Link>
  );
}

/* ───────────────────────────── express home ───────────────────────────── */
export function ExpressHome() {
  const sp = useSearchParams();
  const router = useRouter();
  const [facets, setFacets] = useState<any>(null);
  const [data, setData] = useState<any>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const f = useMemo(() => Object.fromEntries(sp.entries()), [sp]);
  const q = f.q || "";

  const set = useCallback((patch: Record<string, string | null>) => {
    const n = new URLSearchParams(sp.toString());
    Object.entries(patch).forEach(([k, v]) => (v ? n.set(k, v) : n.delete(k)));
    router.replace(`/express${n.toString() ? `?${n}` : ""}`, { scroll: false });
  }, [sp, router]);

  useEffect(() => { api.get("/v1/express/facets").then(setFacets).catch(() => {}); }, []);
  useEffect(() => { setData(null); api.get("/v1/express", f).then(setData).catch(() => setData({ stores: [], items: [], categories: [], meta: {} })); }, [sp]); // eslint-disable-line react-hooks/exhaustive-deps

  const active = ["cuisine", "eta", "rating", "offers_only", "sort"].filter((k) => f[k] && f[k] !== "all" && f[k] !== "recommended").length;
  const offers = data?.items.filter((i: any) => i.offer) || [];

  return (
    <div>
      <section className="bg-gradient-to-l from-brand-deep to-brand text-white">
        <div className="wrap py-7 sm:py-11">
          <h1 className="text-2xl font-extrabold sm:text-4xl">جوعان؟ <span className="text-amber-200">طلباتي</span> بتوصلك بسرعة</h1>
          <p className="mt-2 max-w-xl text-sm text-white/85 sm:text-base">مطاعم ومخابز وبقالة قريبة منك، وتوصيل لباب البيت — سعرها بالليرة السورية مباشرة.</p>
          <form className="mt-5 flex max-w-2xl gap-2" onSubmit={(e) => { e.preventDefault(); set({ q: (new FormData(e.currentTarget).get("q") as string).trim() || null }); }}>
            <div className="relative flex-1"><Search size={18} className="absolute start-3.5 top-1/2 -translate-y-1/2 text-muted" /><input name="q" defaultValue={q} key={q} className="input !ps-11 !text-ink" placeholder="ابحث عن مطعم أو طبق…" /></div>
            <button className="btn bg-amber-400 text-amber-950 hover:bg-amber-300">بحث</button>
          </form>
          <div className="mt-4 flex flex-wrap gap-2 text-sm font-bold"><Link href="/express/errand" className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-4 py-2 hover:bg-white/25"><Package size={15} /> مشوار وشحن</Link><Link href="/my-requests" className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-4 py-2 hover:bg-white/25"><Truck size={15} /> تتبّع طلباتي</Link></div>
        </div>
      </section>

      <div className="wrap py-5">
        <div className="mb-4 flex items-center gap-2">
          <div className="no-scrollbar flex flex-1 gap-2 overflow-x-auto">{(facets?.categories || data?.categories || []).map((c: any) => (
            <button key={c.key} onClick={() => set({ category: c.key === "all" ? null : c.key })} className={cx("chip shrink-0 !px-4", (f.category || "all") === c.key && "chip-on")}>{c.icon && <span>{c.icon}</span>}{c.label}</button>))}</div>
          <button className="btn btn-outline btn-sm shrink-0" onClick={() => setFiltersOpen((o) => !o)}><SlidersHorizontal size={15} /> فلترة{active > 0 && <span className="grid size-5 place-items-center rounded-full bg-brand text-[10px] text-white">{active}</span>}</button>
        </div>

        {filtersOpen && facets && (
          <div className="card card-pad mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Field label="المطبخ"><select className="input" value={f.cuisine || ""} onChange={(e) => set({ cuisine: e.target.value || null })}><option value="">الكل</option>{facets.cuisines.map((c: string) => <option key={c}>{c}</option>)}</select></Field>
            <Field label="وقت التوصيل"><select className="input" value={f.eta || "all"} onChange={(e) => set({ eta: e.target.value === "all" ? null : e.target.value })}>{facets.eta.map((o: any) => <option key={o.key} value={o.key}>{o.label}</option>)}</select></Field>
            <Field label="التقييم"><select className="input" value={f.rating || "all"} onChange={(e) => set({ rating: e.target.value === "all" ? null : e.target.value })}>{facets.ratings.map((o: any) => <option key={o.key} value={o.key}>{o.label}</option>)}</select></Field>
            <Field label="الترتيب"><select className="input" value={f.sort || "recommended"} onChange={(e) => set({ sort: e.target.value })}>{facets.sort.map((o: any) => <option key={o.key} value={o.key}>{o.label}</option>)}</select></Field>
            <label className="flex items-center gap-2 text-sm font-bold"><input type="checkbox" className="accent-[var(--brand)]" checked={f.offers_only === "1"} onChange={(e) => set({ offers_only: e.target.checked ? "1" : null })} /> العروض فقط</label>
            <button className="btn btn-ghost btn-sm justify-self-start" onClick={() => router.replace(`/express${q ? `?q=${encodeURIComponent(q)}` : ""}`)}>مسح الفلاتر</button>
          </div>)}

        {q && <p className="mb-3 flex items-center gap-2 text-sm font-bold">نتائج «{q}» <button className="chip !min-h-7 text-xs" onClick={() => set({ q: null })}><X size={12} /> مسح</button></p>}

        {!data ? <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="h-56" />)}</div> : <>
          {data.stores.length > 0 && <section className="mb-7"><h2 className="h-title mb-3 flex items-center gap-2"><MapPin size={20} className="text-brand" /> متاجر قريبة منك</h2>
            <div className="no-scrollbar -mx-3 flex gap-3 overflow-x-auto px-3 sm:mx-0 sm:grid sm:grid-cols-2 sm:overflow-visible sm:px-0 lg:grid-cols-4">{data.stores.map((s: any) => <StoreCard key={s.id} s={s} />)}</div></section>}
          {offers.length > 0 && !q && !f.offers_only && <section className="mb-7"><h2 className="h-title mb-3 flex items-center gap-2"><Flame size={20} className="text-rose-500" /> عروض اليوم</h2>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{offers.slice(0, 4).map((i: any) => <DishCard key={i.id} item={i} />)}</div></section>}
          <section><h2 className="h-title mb-3">الأطباق {data.meta.items_count > 0 && <small className="text-sm font-bold text-muted">({data.meta.items_count})</small>}</h2>
            {!data.items.length ? <EmptyState icon="🍽️" title="ما لقينا نتائج" text="جرّبي تغيير الفلاتر أو البحث بكلمة ثانية." action={<button className="btn btn-primary" onClick={() => router.replace("/express")}>عرض الكل</button>} /> :
              <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4">{data.items.map((i: any) => <DishCard key={i.id} item={i} />)}</div>}</section>
        </>}
      </div>
    </div>
  );
}

/* ───────────────────────────── store page ───────────────────────────── */
export function ExpressStorePage({ id }: { id: string }) {
  const { user } = useAuth();
  const router = useRouter();
  const toast = useToast();
  const [tab, setTab] = useState<"all" | "offers" | "new">("all");
  const [d, setD] = useState<any>(null);
  const [err, setErr] = useState(false);
  const [following, setFollowing] = useState(false);
  const [followers, setFollowers] = useState(0);
  useEffect(() => { setD(null); api.get(`/v1/express/stores/${id}`, { tab }).then(setD).catch(() => setErr(true)); }, [id, tab]);
  useEffect(() => { api.get(`/v1/express/stores/${id}/follow-status`).then((x) => { setFollowing(x.following); setFollowers(x.followers_count); }).catch(() => {}); }, [id]);
  async function follow() {
    if (!user) return router.push(`/login?redirect=/express/stores/${id}`);
    try { if (following) { await api.delete(`/v1/express/stores/${id}/follow`); setFollowers((n) => n - 1); } else { await api.post(`/v1/express/stores/${id}/follow`); setFollowers((n) => n + 1); } setFollowing(!following); } catch (e) { toast(errMsg(e), "err"); }
  }
  if (err) return <div className="wrap py-10"><EmptyState icon="🏪" title="المتجر غير موجود" action={<Link href="/express" className="btn btn-primary">رجوع</Link>} /></div>;
  if (!d) return <PageLoader />;
  const s = d.store;
  return (
    <div>
      <div className="relative h-44 bg-brand-deep sm:h-60"><Img src={s.image} alt="" className="size-full object-cover opacity-90" /><div className="absolute inset-0 bg-gradient-to-t from-black/60 to-transparent" /></div>
      <div className="wrap">
        <div className="-mt-12 flex flex-wrap items-end gap-3 text-white sm:-mt-16">
          <div className="min-w-0 flex-1"><h1 className="text-2xl font-extrabold drop-shadow sm:text-3xl">{s.name}</h1><p className="text-sm text-white/90">{s.cuisine} · {s.area}</p></div>
          <button className={cx("btn", following ? "bg-white text-brand-strong" : "btn-primary")} onClick={follow}><Heart size={16} fill={following ? "currentColor" : "none"} /> {following ? "تتابعين" : "متابعة"}</button>
        </div>
        <div className="my-4 flex flex-wrap gap-2 text-sm font-bold">
          <span className="chip"><Star size={14} className="text-amber-500" fill="currentColor" /> {s.rating} ({s.total_reviews})</span><span className="chip"><Clock size={14} /> {s.eta}</span><span className="chip"><Bike size={14} /> توصيل {formatSyp(s.delivery_fee_syp)}</span><span className="chip">{followers} متابع</span></div>
        {s.description && <p className="mb-4 max-w-2xl text-sm text-muted">{s.description}</p>}
        <Tabs className="mb-4" value={tab} onChange={setTab} items={[{ key: "all", label: "القائمة" }, { key: "offers", label: "العروض" }, { key: "new", label: "جديد" }]} />
        {!d.items.length ? <EmptyState icon="🍽️" title="ما في أطباق هون" /> : <div className="grid grid-cols-2 gap-3 pb-8 md:grid-cols-3 lg:grid-cols-4">{d.items.map((i: any) => <DishCard key={i.id} item={i} />)}</div>}
      </div>
    </div>
  );
}

/* ───────────────────────────── item page ───────────────────────────── */
export function ExpressItemPage({ id }: { id: string }) {
  const { user } = useAuth();
  const router = useRouter();
  const toast = useToast();
  const [d, setD] = useState<any>(null);
  const [err, setErr] = useState(false);
  const [variant, setVariant] = useState<any>(null);
  const [picked, setPicked] = useState<Record<string, any>>({});
  const [qty, setQty] = useState(1);
  const [wished, setWished] = useState(false);
  const [similar, setSimilar] = useState<any[]>([]);
  const [reviews, setReviews] = useState<any>(null);
  const [questions, setQuestions] = useState<any[]>([]);
  const [tab, setTab] = useState<"reviews" | "qa">("reviews");
  const [rv, setRv] = useState({ rating: 5, body: "", image: null as File | null });
  const [question, setQuestion] = useState("");

  useEffect(() => {
    setD(null); setErr(false);
    api.get(`/v1/express/items/${id}`).then((x) => {
      setD(x);
      setVariant(x.item.variants?.find((v: any) => v.is_default) || x.item.variants?.[0] || null);
      const init: Record<string, any> = {};
      (x.item.extra_groups || []).forEach((g: any) => { const def = g.choices.find((c: any) => c.is_default); if (def) init[g.name] = def; });
      setPicked(init);
    }).catch(() => setErr(true));
    api.get(`/v1/express/items/${id}/similar`).then((x) => setSimilar(x.items)).catch(() => {});
    api.get(`/v1/express/items/${id}/reviews`).then(setReviews).catch(() => {});
    api.get(`/v1/express/items/${id}/questions`).then((x) => setQuestions(x.questions)).catch(() => {});
    api.get(`/v1/express/items/${id}/favorite-status`).then((x) => setWished(x.wished)).catch(() => {});
  }, [id]);

  const unit = useMemo(() => {
    if (!d) return 0;
    const base = Number(variant?.priceNum ?? d.item.priceNum);
    return base + Object.values(picked).reduce((s: number, c: any) => s + Number(c.price_delta || 0), 0);
  }, [d, variant, picked]);

  if (err) return <div className="wrap py-10"><EmptyState icon="🍽️" title="الطبق غير موجود" action={<Link href="/express" className="btn btn-primary">رجوع</Link>} /></div>;
  if (!d) return <PageLoader />;
  const { item, store } = d;

  function add(go = false) {
    const extras = Object.entries(picked).filter(([, c]) => c).map(([group, c]: any) => ({ id: c.id, group, label: c.label, price_delta: c.price_delta }));
    addExpressGuestItem({ item, store, quantity: qty, variant, extras, unitPrice: unit });
    toast("أُضيف للسلة");
    if (go) router.push("/cart");
  }
  async function fav() {
    if (!user) return router.push(`/login?redirect=/express/items/${id}`);
    try { if (wished) await api.delete(`/v1/express/items/${id}/favorite`); else await api.post(`/v1/express/items/${id}/favorite`); setWished(!wished); } catch (e) { toast(errMsg(e), "err"); }
  }
  async function sendReview() {
    try { const r = await api.post(`/v1/express/items/${id}/reviews`, toForm({ rating: rv.rating, body: rv.body, image: rv.image })); toast(r.message); setRv({ rating: 5, body: "", image: null }); api.get(`/v1/express/items/${id}/reviews`).then(setReviews); } catch (e) { toast(errMsg(e), "err"); }
  }
  async function ask() {
    if (!user) return router.push(`/login?redirect=/express/items/${id}`);
    try { const r = await api.post(`/v1/express/items/${id}/questions`, { question }); toast(r.message); setQuestion(""); } catch (e) { toast(e instanceof ApiError ? e.flat : errMsg(e), "err"); }
  }

  return (
    <div className="wrap py-5">
      <nav className="mb-3 flex gap-1.5 text-xs font-bold text-muted"><Link href="/express">طلباتي</Link>/<Link href={`/express/stores/${store.id}`}>{store.name}</Link>/<span>{item.name}</span></nav>
      <div className="grid gap-6 md:grid-cols-2">
        <div className="card relative aspect-[4/3] overflow-hidden !rounded-3xl md:aspect-square"><Img src={item.image} alt={item.name} className="size-full object-cover" fallback="🍽️" /><button onClick={fav} aria-label="مفضلة" className="absolute end-3 top-3 grid size-11 place-items-center rounded-full bg-white shadow-card"><Heart size={20} className={wished ? "text-rose-500" : "text-muted"} fill={wished ? "currentColor" : "none"} /></button></div>
        <div className="space-y-4">
          <div><Link href={`/express/stores/${store.id}`} className="text-sm font-extrabold text-brand">{store.name}</Link><h1 className="text-2xl font-extrabold">{item.name}</h1>
            <div className="mt-1.5 flex flex-wrap items-center gap-3 text-sm font-bold text-muted"><span className="flex items-center gap-1 text-amber-600"><Star size={14} fill="currentColor" /> {item.rating} <span className="text-muted">({item.total_reviews})</span></span><span><Clock size={13} className="inline" /> {item.eta}</span><span><Bike size={13} className="inline" /> {formatSyp(item.delivery_fee_syp)}</span></div></div>
          {item.description && <p className="text-sm leading-relaxed text-muted">{item.description}</p>}
          {item.ingredients && <p className="text-xs text-muted"><b>المكوّنات:</b> {item.ingredients}</p>}
          {item.variants?.length > 1 && <div><p className="label !text-sm !text-ink">الحجم</p><div className="flex flex-wrap gap-2">{item.variants.map((v: any) => <button key={v.id} onClick={() => setVariant(v)} className={cx("chip", variant?.id === v.id && "chip-on")}>{v.label} · {v.price}</button>)}</div></div>}
          {item.extra_groups?.map((g: any) => (
            <div key={g.name}><p className="label !text-sm !text-ink">{g.name}</p><div className="flex flex-wrap gap-2">{g.choices.map((c: any) => {
              const on = picked[g.name]?.id === c.id;
              return <button key={c.id} onClick={() => setPicked((p) => { const n = { ...p }; if (on) delete n[g.name]; else n[g.name] = c; return n; })} className={cx("chip", on && "chip-on")}>{c.label}{c.price_delta_label && <small className="opacity-75"> {c.price_delta_label}</small>}</button>; })}</div></div>))}
          <div className="rounded-2xl bg-brand-tint p-4"><div className="flex items-end justify-between"><span className="text-sm font-bold text-muted">السعر</span><span className="text-2xl font-extrabold text-brand-strong">{formatSyp(unit * qty)}</span></div></div>
          <div className="flex items-center gap-3"><QtyStepper value={qty} onChange={setQty} /><button className="btn btn-primary btn-lg flex-1" onClick={() => add()}><Plus size={18} /> أضف للسلة</button><button className="btn btn-outline btn-lg" onClick={() => add(true)}>اطلب الآن</button></div>
        </div>
      </div>

      <section className="mt-8">
        <Tabs className="mb-4" value={tab} onChange={setTab} items={[{ key: "reviews", label: "التقييمات", count: reviews?.summary.count || undefined }, { key: "qa", label: "أسئلة وأجوبة", count: questions.length || undefined }]} />
        {tab === "reviews" ? (
          <div className="grid gap-5 lg:grid-cols-[1fr_20rem]">
            <ul className="space-y-3">{reviews?.reviews.data.length ? reviews.reviews.data.map((r: any) => (
              <li key={r.id} className="card card-pad"><div className="flex items-center gap-2"><span className="grid size-9 place-items-center rounded-full bg-brand-soft font-extrabold text-brand-strong">{r.avatar_letter}</span><div><b className="text-sm">{r.masked_identity}</b><Stars value={r.rating} /></div></div>{r.body && <p className="mt-2 text-sm">{r.body}</p>}{r.image_url && <Img src={r.image_url} alt="" className="mt-2 h-28 rounded-xl object-cover" />}</li>)) : <li><EmptyState icon="⭐" title="لا تقييمات بعد" /></li>}</ul>
            {reviews?.can_review && user && <div className="card card-pad h-fit space-y-3"><h3 className="font-extrabold">قيّمي الطبق</h3><RatingInput value={rv.rating} onChange={(n) => setRv({ ...rv, rating: n })} /><textarea className="input" rows={3} placeholder="رأيك بالطبق…" value={rv.body} onChange={(e) => setRv({ ...rv, body: e.target.value })} /><input type="file" accept="image/*" className="input" onChange={(e) => setRv({ ...rv, image: e.target.files?.[0] || null })} /><p className="text-xs text-muted">مكافأة: {formatSyp(reviews.rewards.text_syp)} للتعليق، {formatSyp(reviews.rewards.with_photo_syp)} مع صورة.</p><button className="btn btn-primary btn-block" onClick={sendReview}>إرسال التقييم</button></div>}
          </div>
        ) : (
          <div className="space-y-3">{questions.map((q) => <div key={q.id} className="card card-pad"><p className="font-bold">❓ {q.question}</p><p className="mt-1 text-sm text-muted">💬 {q.answer}</p></div>)}
            <div className="card card-pad flex gap-2"><input className="input" placeholder="اسألي عن الطبق…" value={question} onChange={(e) => setQuestion(e.target.value)} /><button className="btn btn-primary" disabled={question.trim().length < 5} onClick={ask}>إرسال</button></div></div>
        )}
      </section>

      {similar.length > 0 && <section className="mt-8 pb-6"><h2 className="h-title mb-3">أطباق مشابهة</h2><div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{similar.slice(0, 4).map((i) => <DishCard key={i.id} item={i} />)}</div></section>}
    </div>
  );
}

/* ───────────────────────────── errands ───────────────────────────── */
const SERVICES = [
  { key: "local_errand", label: "مشوار", icon: ShoppingBag, text: "نشتريلك أغراضك من أي محل بالمدينة" },
  { key: "parcel_receive", label: "استلام طرد", icon: PackageCheck, text: "نستلم طردك من شركة الشحن ونوصله لبابك" },
  { key: "parcel_send", label: "إرسال طرد", icon: Package, text: "نستلم طردك ونشحنه لأي محافظة" },
] as const;
const CATS: [string, string][] = [["grocery", "بقالة"], ["pharmacy", "صيدلية"], ["produce", "خضار وفواكه"], ["household", "أدوات منزلية"], ["other", "أخرى"]];
const SIZES: [string, string][] = [["small", "صغير"], ["medium", "متوسط"], ["large", "كبير"], ["unknown", "غير محدد"]];
const ERRAND_STATUS: Record<string, string> = { pending: "قيد المراجعة", confirmed: "مؤكّد", in_progress: "قيد التنفيذ", completed: "مكتمل", cancelled: "ملغى", delivered: "تم التسليم" };

export function ErrandView() {
  const { user } = useAuth();
  const toast = useToast();
  const [cfg, setCfg] = useState<any>(null);
  const [type, setType] = useState<(typeof SERVICES)[number]["key"]>("local_errand");
  const [f, setF] = useState<any>({ category: "grocery", urgency: "normal", parcel_size: "unknown", store_preference: "any", shipping_carrier: "", items: [{ name: "", qty: "1", note: "" }], origin_governorate: "", destination_governorate: "", origin_details: "", parcel_description: "", delivery_address: "", contact_phone: user?.phone || "", customer_note: "", budget_syp: "" });
  const [quote, setQuote] = useState<any>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [done, setDone] = useState<any>(null);
  const [mine, setMine] = useState<any[]>([]);
  const set = (k: string, v: any) => { setF((p: any) => ({ ...p, [k]: v })); setConfirmed(false); };

  useEffect(() => { api.get("/v1/express/errands/pricing-config").then(setCfg).catch(() => {}); }, []);
  useEffect(() => { if (user) { setF((p: any) => ({ ...p, contact_phone: p.contact_phone || user.phone || "" })); api.get("/v1/express/errands/mine").then((d) => setMine(d.data)).catch(() => {}); } }, [user, done]);

  const quoteBody = useMemo(() => ({
    service_type: type, urgency: f.urgency, ...(type === "local_errand" ? { category: f.category, items_count: Math.max(1, f.items.filter((i: any) => i.name.trim()).length) } : { origin_governorate: f.origin_governorate || undefined, destination_governorate: f.destination_governorate || undefined, parcel_size: f.parcel_size, shipping_carrier: f.shipping_carrier || undefined }),
  }), [type, f]);
  useEffect(() => {
    if (type !== "local_errand" && (!f.origin_governorate || !f.destination_governorate)) { setQuote(null); return; }
    const t = setTimeout(() => api.post("/v1/express/errands/quote", quoteBody).then(setQuote).catch(() => setQuote(null)), 250);
    return () => clearTimeout(t);
  }, [quoteBody]); // eslint-disable-line react-hooks/exhaustive-deps

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setErrs({});
    if (!quote) return toast("اكملي بيانات المحافظات لعرض السعر", "err");
    setBusy(true);
    try {
      const body: any = { service_type: type, delivery_address: f.delivery_address, contact_phone: f.contact_phone, customer_note: f.customer_note || null, urgency: f.urgency, quote_confirmed: confirmed, budget_syp: f.budget_syp ? Number(f.budget_syp) : null };
      if (type === "local_errand") Object.assign(body, { category: f.category, items: f.items.filter((i: any) => i.name.trim()), store_preference: f.store_preference, store_name: f.store_preference === "specific" ? f.store_name : null, destination_governorate: f.destination_governorate || null });
      else Object.assign(body, { origin_governorate: f.origin_governorate, destination_governorate: f.destination_governorate, parcel_size: f.parcel_size, shipping_carrier: f.shipping_carrier || quote.shipping_carrier, parcel_description: f.parcel_description, origin_details: f.origin_details || null });
      setDone(await api.post("/v1/express/errands", body));
    } catch (er) { if (er instanceof ApiError) setErrs(Object.fromEntries(Object.entries(er.errors).map(([k, v]) => [k, v[0]]))); toast(errMsg(er), "err"); } finally { setBusy(false); }
  }

  if (done) return (
    <div className="wrap max-w-xl py-10"><div className="card card-pad space-y-3 text-center !rounded-3xl"><div className="text-6xl">🎉</div><h1 className="text-2xl font-extrabold">وصلنا طلبك!</h1><p className="text-muted">{done.message}</p><p className="rounded-xl bg-brand-tint p-3 font-extrabold">رقم المرجع: <span className="ltr">{done.reference}</span></p><div className="flex justify-center gap-2"><button className="btn btn-outline" onClick={() => { setDone(null); setConfirmed(false); }}>طلب جديد</button><Link href="/my-requests" className="btn btn-primary">تتبّع طلباتي</Link></div></div></div>);

  const fe = (k: string) => errs[k];
  return (
    <div className="wrap max-w-3xl py-6">
      <h1 className="text-2xl font-extrabold">مشوار وشحن</h1><p className="mt-1 text-sm text-muted">اطلبي مندوب يشتريلك أغراضك أو يستلم/يرسل طردك — بسعر واضح قبل التأكيد.</p>
      <div className="mt-4 grid gap-2.5 sm:grid-cols-3">{SERVICES.map((s) => { const I = s.icon; return (
        <button key={s.key} onClick={() => { setType(s.key); setConfirmed(false); }} aria-pressed={type === s.key} className={cx("card p-4 text-start transition", type === s.key ? "!border-brand ring-2 ring-brand" : "hover:shadow-pop")}><I className="mb-2 text-brand" /><b className="block">{s.label}</b><span className="text-xs text-muted">{s.text}</span></button>); })}</div>

      <form onSubmit={submit} className="mt-5 space-y-4">
        {type === "local_errand" ? (
          <section className="card card-pad space-y-3"><h2 className="font-extrabold">تفاصيل المشوار</h2>
            <Field label="نوع المشوار" error={fe("category")}><div className="flex flex-wrap gap-2">{CATS.map(([k, l]) => <button type="button" key={k} className={cx("chip", f.category === k && "chip-on")} onClick={() => set("category", k)}>{l}</button>)}</div></Field>
            <div className="space-y-2"><span className="label">الأغراض</span>{f.items.map((it: any, i: number) => (
              <div key={i} className="flex gap-2"><input className="input flex-1" placeholder="اسم الغرض" value={it.name} onChange={(e) => set("items", f.items.map((x: any, j: number) => j === i ? { ...x, name: e.target.value } : x))} /><input className="input !w-20" placeholder="الكمية" value={it.qty} onChange={(e) => set("items", f.items.map((x: any, j: number) => j === i ? { ...x, qty: e.target.value } : x))} />{f.items.length > 1 && <button type="button" className="btn btn-ghost btn-sm" onClick={() => set("items", f.items.filter((_: any, j: number) => j !== i))}><X size={15} /></button>}</div>))}
              {fe("items") && <span className="field-error block">{fe("items")}</span>}
              {f.items.length < 40 && <button type="button" className="btn btn-soft btn-sm" onClick={() => set("items", [...f.items, { name: "", qty: "1", note: "" }])}><Plus size={14} /> غرض آخر</button>}</div>
            <Field label="المتجر"><div className="flex gap-2"><button type="button" className={cx("chip", f.store_preference === "any" && "chip-on")} onClick={() => set("store_preference", "any")}>أي متجر</button><button type="button" className={cx("chip", f.store_preference === "specific" && "chip-on")} onClick={() => set("store_preference", "specific")}>متجر محدد</button></div></Field>
            {f.store_preference === "specific" && <Field label="اسم المتجر" error={fe("store_name")}><input className="input" value={f.store_name || ""} onChange={(e) => set("store_name", e.target.value)} /></Field>}
          </section>
        ) : (
          <section className="card card-pad space-y-3"><h2 className="font-extrabold">تفاصيل الطرد</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="محافظة المرسل" error={fe("origin_governorate")}><select className="input" value={f.origin_governorate} onChange={(e) => set("origin_governorate", e.target.value)}><option value="">اختاري</option>{GOVERNORATES.map((g) => <option key={g}>{g}</option>)}</select></Field>
              <Field label="محافظة الوجهة" error={fe("destination_governorate")}><select className="input" value={f.destination_governorate} onChange={(e) => set("destination_governorate", e.target.value)}><option value="">اختاري</option>{GOVERNORATES.map((g) => <option key={g}>{g}</option>)}</select></Field></div>
            {type === "parcel_receive" && <Field label="تفاصيل المرسل / شركة الشحن" error={fe("origin_details")}><input className="input" value={f.origin_details} onChange={(e) => set("origin_details", e.target.value)} /></Field>}
            <Field label="وصف الطرد" error={fe("parcel_description")}><input className="input" value={f.parcel_description} onChange={(e) => set("parcel_description", e.target.value)} /></Field>
            <Field label="الحجم"><div className="flex flex-wrap gap-2">{SIZES.map(([k, l]) => <button type="button" key={k} className={cx("chip", f.parcel_size === k && "chip-on")} onClick={() => set("parcel_size", k)}>{l}</button>)}</div></Field>
            {cfg && <Field label="شركة الشحن" error={fe("shipping_carrier")}><div className="grid gap-2 sm:grid-cols-2">{cfg.carriers.map((c: any) => <button type="button" key={c.key} disabled={!c.available} onClick={() => set("shipping_carrier", c.key)} className={cx("rounded-xl border-2 p-3 text-start text-sm font-bold disabled:opacity-50", (f.shipping_carrier || quote?.shipping_carrier) === c.key ? "border-brand bg-brand-tint" : "border-line")}>{c.label}{c.badge && <span className="badge badge-mute ms-2">{c.badge}</span>}</button>)}</div></Field>}
          </section>)}

        <section className="card card-pad space-y-3"><h2 className="font-extrabold">التوصيل والتواصل</h2>
          <Field label="عنوان التوصيل / الاستلام" error={fe("delivery_address")}><textarea className="input" rows={2} required value={f.delivery_address} onChange={(e) => set("delivery_address", e.target.value)} /></Field>
          <div className="grid gap-3 sm:grid-cols-2"><Field label="رقم التواصل" error={fe("contact_phone")}><input className="input ltr text-start" required value={f.contact_phone} onChange={(e) => set("contact_phone", e.target.value)} /></Field>
            {type === "local_errand" && <Field label="ميزانية الأغراض (اختياري)" error={fe("budget_syp")}><input className="input" type="number" min={1000} value={f.budget_syp} onChange={(e) => set("budget_syp", e.target.value)} /></Field>}</div>
          <Field label="ملاحظات"><input className="input" value={f.customer_note} onChange={(e) => set("customer_note", e.target.value)} /></Field>
          <label className="flex items-center gap-2 text-sm font-bold"><input type="checkbox" className="accent-[var(--brand)]" checked={f.urgency === "urgent"} onChange={(e) => set("urgency", e.target.checked ? "urgent" : "normal")} /> مستعجل (رسوم إضافية)</label>
        </section>

        <section className="card card-pad !bg-brand-tint">
          <h2 className="mb-2 font-extrabold">عرض السعر</h2>
          {!quote ? <p className="text-sm text-muted">اختاري المحافظات لعرض السعر.</p> : <>
            <ul className="space-y-1.5 text-sm">{quote.lines.map((l: any) => <li key={l.key} className="flex justify-between"><span className="text-muted">{l.label}</span><b>{l.amount_label}</b></li>)}</ul>
            <p className="mt-2 flex items-baseline justify-between border-t border-line pt-2"><b>الإجمالي</b><span className="text-2xl font-extrabold text-brand-strong">{quote.total_label}</span></p>
            <p className="mt-2 text-xs text-muted">{quote.disclaimer}</p>
            <label className="mt-3 flex items-start gap-2 text-sm font-bold"><input type="checkbox" className="mt-1 accent-[var(--brand)]" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} /> أؤكد عرض السعر ({quote.total_label}) وأوافق على الشروط.</label>{fe("quote_confirmed") && <span className="field-error block">{fe("quote_confirmed")}</span>}</>}
        </section>
        <button className="btn btn-primary btn-lg btn-block" disabled={busy || !quote || !confirmed}>{busy ? "جاري الإرسال…" : "إرسال الطلب"}</button>
      </form>

      {user && mine.length > 0 && <section className="mt-8"><h2 className="h-title mb-3">طلباتي السابقة</h2><ul className="space-y-2">{mine.map((r) => <li key={r.id} className="card flex items-center justify-between gap-2 p-3 text-sm"><div><b>{r.service_label}</b> <span className="ltr text-xs text-muted">{r.reference}</span></div><div className="flex items-center gap-2"><b className="text-brand-strong">{formatSyp(r.quote_total_syp)}</b><span className="badge badge-brand">{ERRAND_STATUS[r.status] || r.status}</span></div></li>)}</ul></section>}
    </div>
  );
}

/* ───────────────────────────── express checkout ───────────────────────────── */
export function ExpressCheckout() {
  const router = useRouter();
  const toast = useToast();
  const { user, ready } = useAuth();
  const { lines, loading } = useCartLines();
  const [addresses, setAddresses] = useState<any[]>([]);
  const [addr, setAddr] = useState<number | "new" | null>(null);
  const [text, setText] = useState("");
  const [phone, setPhone] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const rows = lines.filter((l) => l.kind === "express");

  useEffect(() => {
    if (!ready || !user) return;
    setPhone(user.phone || "");
    api.get("/addresses").then((a) => { setAddresses(a); setAddr((a.find((x: any) => x.is_default) || a[0])?.id ?? "new"); }).catch(() => setAddr("new"));
  }, [ready, user?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const subtotal = rows.reduce((s, l) => s + l.unitSyp * l.quantity, 0);
  const stores = Array.from(new Set(rows.map((l) => l.raw.store_name))).filter(Boolean);

  if (!ready || loading) return <PageLoader />;
  if (!user) return <div className="wrap py-10"><EmptyState icon="🔐" title="سجّلي دخولك لإتمام الطلب" action={<Link href="/login?redirect=/checkout/express" className="btn btn-primary">تسجيل الدخول</Link>} /></div>;
  if (!rows.length) return <div className="wrap py-10"><EmptyState icon="🍽️" title="ما في أطباق بالسلة" action={<Link href="/express" className="btn btn-primary">تصفّحي المطاعم</Link>} /></div>;

  async function place() {
    setBusy(true); setErr("");
    try {
      const body: any = {
        items: rows.map((l) => ({ item_id: l.raw.express_item_id, variant_id: l.raw.variant_id || null, extra_ids: (l.raw.extras || []).map((e: any) => e.id), quantity: l.quantity })),
        customer_note: note.trim() || null,
      };
      if (typeof addr === "number") body.address_id = addr; else { body.delivery_address = text; body.contact_phone = phone; }
      const d = await api.post("/v1/express/orders", body);
      clearGuestWhere((i) => i.type === "express");
      window.dispatchEvent(new CustomEvent("wasla-cart-changed"));
      toast(d.message);
      router.push(d.orders.length === 1 ? `/express/orders/${d.orders[0].id}` : "/my-requests");
    } catch (e) { setErr(e instanceof ApiError ? e.flat : errMsg(e)); } finally { setBusy(false); }
  }

  return (
    <div className="wrap max-w-4xl py-6">
      <h1 className="h-title mb-4">إتمام طلب الأطباق</h1>
      <div className="grid items-start gap-5 lg:grid-cols-[1fr_20rem]">
        <div className="space-y-4">
          <section className="card card-pad space-y-3"><h2 className="font-extrabold">عنوان التوصيل</h2>
            {addresses.map((a) => <label key={a.id} className={cx("flex cursor-pointer items-start gap-3 rounded-xl border-2 p-3 text-sm", addr === a.id ? "border-brand bg-brand-tint" : "border-line")}><input type="radio" className="mt-1 accent-[var(--brand)]" checked={addr === a.id} onChange={() => setAddr(a.id)} /><span><b>{a.label || a.label_type_ar}</b> · {a.recipient_name}<br /><span className="text-muted">{a.street_address}، {a.city}</span></span></label>)}
            <label className={cx("flex cursor-pointer items-start gap-3 rounded-xl border-2 p-3 text-sm", addr === "new" ? "border-brand bg-brand-tint" : "border-line")}><input type="radio" className="mt-1 accent-[var(--brand)]" checked={addr === "new"} onChange={() => setAddr("new")} /><b>عنوان آخر</b></label>
            {addr === "new" && <div className="space-y-3"><Field label="العنوان بالتفصيل"><textarea className="input" rows={2} value={text} onChange={(e) => setText(e.target.value)} placeholder="المدينة، الحي، الشارع، البناء…" /></Field><Field label="رقم التواصل"><input className="input ltr text-start" value={phone} onChange={(e) => setPhone(e.target.value)} /></Field></div>}
          </section>
          <section className="card card-pad space-y-2"><h2 className="font-extrabold">ملاحظات للمطعم</h2><textarea className="input" rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="مثال: بدون بصل، رن الجرس…" /></section>
          <section className="card card-pad"><h2 className="mb-2 font-extrabold">طريقة الدفع</h2><p className="rounded-xl bg-brand-tint p-3 text-sm font-bold">💵 الدفع عند الاستلام (كاش للمندوب)</p></section>
        </div>
        <aside className="card card-pad space-y-3 lg:sticky lg:top-24">
          <h2 className="font-extrabold">ملخص الطلب {stores.length > 1 && <small className="text-xs text-muted">({stores.length} مطاعم — طلب منفصل لكل مطعم)</small>}</h2>
          <ul className="space-y-2 text-sm">{rows.map((l) => <li key={l.key} className="flex justify-between gap-2"><span>{l.name} × {l.quantity}{l.meta && <small className="block text-xs text-muted">{l.meta}</small>}</span><b className="shrink-0">{formatSyp(l.unitSyp * l.quantity)}</b></li>)}</ul>
          <div className="flex justify-between border-t border-line pt-3 text-sm"><span className="text-muted">المجموع</span><b>{formatSyp(subtotal)}</b></div>
          <p className="text-xs text-muted">رسوم التوصيل تُضاف حسب كل مطعم عند التأكيد.</p>
          {err && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm font-bold text-danger">{err}</p>}
          <button className="btn btn-primary btn-lg btn-block" disabled={busy || (addr === "new" && (!text.trim() || !phone.trim()))} onClick={place}>{busy ? "جاري الإرسال…" : "تأكيد الطلب"}</button>
        </aside>
      </div>
    </div>
  );
}

/* ───────────────────────────── express order tracking ───────────────────────────── */
export function ExpressOrderPage({ id }: { id: string }) {
  const { user, ready } = useAuth();
  const toast = useToast();
  const [o, setO] = useState<any>(null);
  const [err, setErr] = useState(false);
  const [cancel, setCancel] = useState<string | null>(null);
  const load = useCallback(() => api.get(`/v1/express/orders/${id}`).then((d) => setO(d.order)).catch(() => setErr(true)), [id]);
  useEffect(() => { if (ready && user) load(); else if (ready) setErr(true); }, [ready, user, load]);
  useEffect(() => { if (!o || ["delivered", "cancelled"].includes(o.status)) return; const t = setInterval(load, 15000); return () => clearInterval(t); }, [o?.status, load]); // eslint-disable-line react-hooks/exhaustive-deps
  if (err) return <div className="wrap py-10"><EmptyState icon="🔎" title="ما لقينا الطلب" action={<Link href="/my-requests" className="btn btn-primary">طلباتي</Link>} /></div>;
  if (!o) return <PageLoader />;
  const order = ["pending", "preparing", "out_for_delivery", "delivered"];
  const idx = order.indexOf(o.status);
  const steps = [["pending", "تم الاستلام"], ["preparing", "قيد التحضير"], ["out_for_delivery", "مع المندوب"], ["delivered", "تم التسليم"]].map(([k, l], i) => ({ key: k, label: l, done: idx > i || o.status === "delivered", current: idx === i && o.status !== "delivered" }));
  return (
    <div className="wrap max-w-2xl space-y-4 py-6">
      <header className="flex flex-wrap items-center justify-between gap-2"><div><h1 className="h-title">طلب {o.store?.name}</h1><p className="ltr text-sm text-muted">{o.reference}</p></div><span className={cx("badge", o.status === "cancelled" ? "badge-bad" : o.status === "delivered" ? "badge-ok" : "badge-brand")}>{o.status_label}</span></header>
      {o.status !== "cancelled" && <section className="card card-pad"><Stepper steps={steps} /></section>}
      {o.status === "cancelled" && o.cancel_reason && <p className="rounded-xl bg-red-50 p-3 text-sm font-bold text-danger">سبب الإلغاء: {o.cancel_reason}</p>}
      <section className="card card-pad space-y-2"><h2 className="font-extrabold">الأطباق</h2><ul className="divide-y divide-line/70 text-sm">{o.items.map((i: any) => <li key={i.id} className="flex items-center gap-3 py-2"><Img src={i.image} alt="" className="size-12 rounded-xl object-cover" fallback="🍽️" /><span className="flex-1">{i.name} × {i.quantity}{i.option_label && <small className="block text-xs text-muted">{i.option_label}</small>}</span><b>{formatSyp(i.line_total_syp)}</b></li>)}</ul>
        <div className="space-y-1 border-t border-line pt-2 text-sm"><p className="flex justify-between"><span className="text-muted">المجموع</span>{formatSyp(o.subtotal_syp)}</p><p className="flex justify-between"><span className="text-muted">التوصيل</span>{formatSyp(o.delivery_fee_syp)}</p><p className="flex justify-between text-lg font-extrabold"><span>الإجمالي</span><span className="text-brand-strong">{formatSyp(o.total_syp)}</span></p></div></section>
      <section className="card card-pad text-sm"><p><MapPin size={14} className="me-1 inline text-brand" />{o.delivery_address}</p><p className="mt-1 text-muted">{o.payment_label} · <span className="ltr">{o.contact_phone}</span></p></section>
      {o.can_cancel && <button className="btn btn-outline btn-block !text-danger" onClick={() => setCancel("")}>إلغاء الطلب</button>}
      <Modal open={cancel !== null} onClose={() => setCancel(null)} title="إلغاء الطلب" size="sm" footer={<><button className="btn btn-ghost" onClick={() => setCancel(null)}>رجوع</button><button className="btn btn-primary" disabled={(cancel || "").trim().length < 3} onClick={async () => { try { await api.post(`/v1/express/orders/${id}/cancel`, { reason: cancel }); setCancel(null); toast("تم إلغاء الطلب", "info"); load(); } catch (e) { toast(errMsg(e), "err"); } }}>تأكيد الإلغاء</button></>}>
        <textarea className="input" rows={3} placeholder="سبب الإلغاء…" value={cancel || ""} onChange={(e) => setCancel(e.target.value)} /></Modal>
    </div>
  );
}
