"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Camera, Check, ChevronDown, Clock, Filter, Flame, Search, SlidersHorizontal, TrendingUp, X } from "lucide-react";
import { takeQueuedImage } from "@/lib/imageSearch";
import { api, errMsg } from "@/lib/api";
import { cx, formatNum, productUrl } from "@/lib/format";
import { clearRecentSearches, getRecentSearches, pushRecentSearch, removeRecentSearch } from "@/lib/local";
import { EmptyState, Pagination, useDebounced, useOutsideClick } from "@/components/ui";
import { useConfig } from "@/components/providers";
import { ProductCard, ProductGridSkeleton } from "./ProductCard";

const SPEC_KEYS = ["material", "type", "occasion", "age", "fit", "pattern", "length", "heel_height", "style"];
const FILTER_KEYS = ["section", "sort", "category_id", "subcategory_id", "brand_id", "store_id", "collection_id", "min_price", "max_price",
  "color", "size", "rating", "gender", ...SPEC_KEYS, "discount", "in_stock", "fast_delivery", "q"];
const DEFAULT_SECTIONS: Record<string, string> = { all: "كل المنتجات", new: "المنتجات الجديدة", bestsellers: "الأكثر مبيعاً", most_viewed: "الأكثر مشاهدة", top_rated: "الأعلى تقييماً", offers: "العروض", flash: "Flash Sale", recommended: "المقترحة" };
const DEFAULT_SORTS: Record<string, string> = { newest: "الأحدث", bestsellers: "الأكثر مبيعاً", most_viewed: "الأكثر مشاهدة", top_rated: "الأعلى تقييماً", price_asc: "السعر: من الأقل", price_desc: "السعر: من الأعلى", discount: "أكبر خصم", trending: "الرائج" };

function FilterGroup({ title, children, open = true }: { title: string; children: React.ReactNode; open?: boolean }) {
  return (
    <details open={open} className="group border-b border-line py-3 last:border-0">
      <summary className="flex cursor-pointer list-none items-center justify-between text-[13.5px] font-extrabold">
        {title}<ChevronDown size={16} className="text-muted transition group-open:rotate-180" />
      </summary>
      <div className="mt-2.5 flex flex-wrap gap-1.5">{children}</div>
    </details>
  );
}

function Opt({ on, onClick, children, count }: { on: boolean; onClick: () => void; children: React.ReactNode; count?: number }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={on}
      className={cx("flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[12.5px] font-bold transition", on ? "border-brand-deep bg-brand-deep text-white" : "border-line bg-white hover:border-brand-deep/50 hover:text-brand-deep")}>
      {on && <Check size={13} className="text-gold" />}{children}{count != null && <span className={cx("text-[10px]", on ? "text-white/80" : "text-muted")}>{count}</span>}
    </button>
  );
}

const QUICK_SECTIONS = ["all", "new", "bestsellers", "offers", "top_rated"];

export function CatalogBrowser({ variant = "shop", title }: { variant?: "home" | "shop"; title?: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const cfg = useConfig();
  const [facets, setFacets] = useState<any>({});
  const [data, setData] = useState<{ data: any[]; meta: any } | null>(null);
  const [loading, setLoading] = useState(true);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [imgMode, setImgMode] = useState<{ active: boolean; busy: boolean; error: string }>({ active: false, busy: false, error: "" });
  const [imgResults, setImgResults] = useState<any[]>([]);
  const imgRef = useRef<HTMLInputElement>(null);
  const topRef = useRef<HTMLDivElement>(null);

  const qs = sp.toString();
  const get = (k: string) => sp.get(k) || "";
  const page = Number(sp.get("page") || 1);
  const section = get("section") || "all";

  const setParams = useCallback((patch: Record<string, string | number | null | undefined | false>, resetPage = true) => {
    const p = new URLSearchParams(sp.toString());
    Object.entries(patch).forEach(([k, v]) => {
      if (v === null || v === undefined || v === "" || v === false) p.delete(k); else p.set(k, String(v));
    });
    if (resetPage) p.delete("page");
    const s = p.toString();
    router.replace(`${pathname}${s ? `?${s}` : ""}`, { scroll: false });
  }, [sp, router, pathname]);

  const toggle = (k: string, v: string | number) => setParams({ [k]: String(get(k)) === String(v) ? "" : v });

  // data
  useEffect(() => {
    const params = Object.fromEntries(sp.entries());
    delete params.page;
    const rate = cfg.currency.aed_to_syp || 1;
    // the UI works in SYP; the API filters on AED
    if (params.min_price) params.min_price = String(Math.floor(Number(params.min_price) / rate));
    if (params.max_price) params.max_price = String(Math.ceil(Number(params.max_price) / rate));
    let alive = true;
    setLoading(true);
    Promise.all([
      api.get("/v1/catalog", { ...params, page, per_page: variant === "home" ? 12 : 16 }),
      api.get("/v1/catalog/facets", params),
    ]).then(([list, fac]) => {
      if (!alive) return;
      setData(list); setFacets(fac); setImgResults([]);
    }).catch(() => alive && setData({ data: [], meta: { total: 0, last_page: 1 } })).finally(() => alive && setLoading(false));
    return () => { alive = false; };
  }, [qs, cfg.currency.aed_to_syp, variant]); // eslint-disable-line react-hooks/exhaustive-deps

  // زر الكاميرا بالهيدر بيختار الصورة بنفسه وبيبعتها لهون
  useEffect(() => {
    const run = () => { const f = takeQueuedImage(); if (f) searchImage(f); };
    run();
    window.addEventListener("wasla:image-search", run);
    return () => window.removeEventListener("wasla:image-search", run);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    document.body.style.overflow = filtersOpen ? "hidden" : "";
    return () => { document.body.style.overflow = ""; };
  }, [filtersOpen]);

  const available: string[] = facets.available_filters || [];
  const show = (k: string) => !available.length || available.includes(k);
  const active = FILTER_KEYS.filter((k) => !["section", "sort", "q"].includes(k) && get(k)).length;
  const sections = facets.sections || DEFAULT_SECTIONS;
  const sorts = facets.sorts || DEFAULT_SORTS;
  const meta = data?.meta || { total: 0, last_page: 1 };
  const products = imgMode.active ? imgResults : data?.data || [];

  function activeChips() {
    const out: { k: string; label: string }[] = [];
    const named = (list: any[] | undefined, id: string, key = "name") => list?.find((x) => String(x.id) === id)?.[key];
    const catName = (id: string) => {
      for (const c of facets.categories || []) { if (String(c.id) === id) return c.name; for (const ch of c.children || []) if (String(ch.id) === id) return ch.name; }
    };
    if (get("category_id")) out.push({ k: "category_id", label: catName(get("category_id")) || "تصنيف" });
    if (get("subcategory_id")) out.push({ k: "subcategory_id", label: catName(get("subcategory_id")) || "تصنيف فرعي" });
    if (get("brand_id")) out.push({ k: "brand_id", label: named(facets.brands, get("brand_id")) || "براند" });
    if (get("store_id")) out.push({ k: "store_id", label: named(facets.stores, get("store_id")) || "متجر" });
    if (get("collection_id")) out.push({ k: "collection_id", label: named(facets.collections, get("collection_id")) || "مجموعة" });
    if (get("min_price") || get("max_price")) out.push({ k: "price", label: `السعر ${get("min_price") || 0} – ${get("max_price") || "∞"}` });
    for (const k of ["color", "size", "gender", ...SPEC_KEYS]) if (get(k)) out.push({ k, label: `${facets.labels?.[k] || k}: ${get(k)}` });
    if (get("rating")) out.push({ k: "rating", label: `${get("rating")}+ نجوم` });
    if (get("discount")) out.push({ k: "discount", label: "عليه خصم" });
    if (get("in_stock")) out.push({ k: "in_stock", label: "متوفر فقط" });
    if (get("fast_delivery")) out.push({ k: "fast_delivery", label: "توصيل سريع" });
    return out;
  }
  const clearAll = () => { setImgMode({ active: false, busy: false, error: "" }); const keep = get("q") ? { q: get("q") } : {}; router.replace(`${pathname}${keep.q ? `?q=${encodeURIComponent(keep.q)}` : ""}`, { scroll: false }); };

  async function onImage(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (file) await searchImage(file);
  }

  async function searchImage(file: File) {
    document.getElementById("wasla-products")?.scrollIntoView({ behavior: "smooth", block: "start" });
    setImgMode({ active: true, busy: true, error: "" });
    try {
      const fd = new FormData(); fd.append("image", file);
      const r = await api.post("/v1/products/search-by-image", fd);
      // Laravel بيرجّع { score, match, product } لكل نتيجة
      setImgResults((r.data || []).map((h: any) => {
        const p = h.product || h;
        return { ...p, _match: h.match || (h.score ? `${Math.round(h.score * 100)}%` : null) };
      }));
      setImgMode({ active: true, busy: false, error: r.data?.length ? "" : "ما لقينا منتجات مشابهة." });
    } catch (err) {
      setImgMode({ active: true, busy: false, error: errMsg(err, "تعذر البحث بالصورة.") });
    }
  }

  const SECTION_SORT: Record<string, string> = { bestsellers: "bestsellers", most_viewed: "most_viewed", top_rated: "top_rated", new: "newest", flash: "discount", offers: "discount" };
  const pickSection = (k: string) => { setImgMode({ active: false, busy: false, error: "" }); setParams({ section: k === "all" ? "" : k, sort: k === "all" || k === "recommended" ? "" : SECTION_SORT[k] || "" }); };
  const topCat = (facets.categories || []).find((c: any) => String(c.id) === get("category_id"));

  const FiltersPanel = (
    <>
      {facets.categories?.length > 0 && (
        <FilterGroup title="التصنيف">
          <Opt on={!get("category_id") && !get("subcategory_id")} onClick={() => setParams({ category_id: "", subcategory_id: "" })}>الكل</Opt>
          <div className="w-full space-y-1">
            {facets.categories.map((c: any) => (
              <div key={c.id}>
                <button type="button" onClick={() => setParams({ category_id: String(get("category_id")) === String(c.id) ? "" : c.id, subcategory_id: "" })}
                  className={cx("flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-start text-[13px] font-extrabold transition", String(get("category_id")) === String(c.id) ? "bg-brand text-white" : "hover:bg-brand-soft")}>
                  <span>{c.icon} {c.name}</span>
                </button>
                {String(get("category_id")) === String(c.id) && c.children?.length > 0 && (
                  <div className="my-1 ms-3 flex flex-col gap-0.5 border-s-2 border-brand-soft ps-2">
                    {c.children.map((ch: any) => (
                      <button key={ch.id} type="button" onClick={() => setParams({ subcategory_id: String(get("subcategory_id")) === String(ch.id) ? "" : ch.id })}
                        className={cx("rounded-md px-2 py-1 text-start text-[13px] font-bold", String(get("subcategory_id")) === String(ch.id) ? "bg-brand-soft text-brand-strong" : "text-muted hover:text-brand")}>{ch.name}</button>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </FilterGroup>
      )}
      {facets.collections?.length > 0 && <FilterGroup title="المجموعات" open={false}>{facets.collections.map((c: any) => <Opt key={c.id} on={String(get("collection_id")) === String(c.id)} onClick={() => toggle("collection_id", c.id)}>{c.name}</Opt>)}</FilterGroup>}
      {show("price") && (
        <FilterGroup title="السعر (ل.س)">
          <div className="flex w-full items-center gap-2">
            <PriceInput value={get("min_price")} placeholder={facets.price?.min ? formatNum(cfg.syp(facets.price.min, "product")) : "من"} onCommit={(v) => setParams({ min_price: v })} />
            <span className="text-muted">–</span>
            <PriceInput value={get("max_price")} placeholder={facets.price?.max ? formatNum(cfg.syp(facets.price.max, "product")) : "إلى"} onCommit={(v) => setParams({ max_price: v })} />
          </div>
        </FilterGroup>
      )}
      {show("brand") && facets.brands?.length > 0 && <FilterGroup title="البراند">{facets.brands.map((b: any) => <Opt key={b.id} on={String(get("brand_id")) === String(b.id)} count={b.count} onClick={() => toggle("brand_id", b.id)}>{b.name}</Opt>)}</FilterGroup>}
      {show("store") && facets.stores?.length > 0 && <FilterGroup title="المتجر" open={false}>{facets.stores.map((s: any) => <Opt key={s.id} on={String(get("store_id")) === String(s.id)} count={s.count} onClick={() => toggle("store_id", s.id)}>{s.name}</Opt>)}</FilterGroup>}
      {show("color") && facets.colors?.length > 0 && <FilterGroup title="اللون">{facets.colors.map((c: any) => <Opt key={c.value} on={get("color") === c.value} onClick={() => toggle("color", c.value)}>{c.value}</Opt>)}</FilterGroup>}
      {show("size") && facets.sizes?.length > 0 && <FilterGroup title="المقاس">{facets.sizes.map((s: any) => <Opt key={s.value} on={get("size") === s.value} onClick={() => toggle("size", s.value)}>{s.value}</Opt>)}</FilterGroup>}
      {show("rating") && <FilterGroup title="التقييم" open={false}>{[4, 3, 2].map((r) => <Opt key={r} on={Number(get("rating")) === r} onClick={() => toggle("rating", r)}>{r}+ نجوم</Opt>)}</FilterGroup>}
      {show("gender") && facets.genders && <FilterGroup title="الجنس" open={false}>{facets.genders.map((g: any) => <Opt key={g.value} on={get("gender") === g.value} onClick={() => toggle("gender", g.value)}>{g.label}</Opt>)}</FilterGroup>}
      {SPEC_KEYS.filter((k) => show(k) && facets.specs?.[k]?.length).map((k) => (
        <FilterGroup key={k} title={facets.labels?.[k] || k} open={false}>{facets.specs[k].map((o: any) => <Opt key={o.value} on={get(k) === o.value} onClick={() => toggle(k, o.value)}>{o.value}</Opt>)}</FilterGroup>
      ))}
      <div className="space-y-2.5 pt-3">
        {[["discount", "عليه خصم"], ["in_stock", "متوفر فقط"], ["fast_delivery", "توصيل سريع"]].map(([k, l]) => (
          <label key={k} className="flex cursor-pointer items-center gap-2.5 text-sm font-bold">
            <input type="checkbox" className="size-4 accent-[var(--brand-deep)]" checked={!!get(k)} onChange={(e) => setParams({ [k]: e.target.checked ? 1 : "" })} />{l}
          </label>
        ))}
      </div>
    </>
  );

  return (
    <section ref={topRef} id="wasla-products" aria-labelledby="catalog-title" className="scroll-mt-28">
      <h1 id="catalog-title" className={cx(get("q") ? "h-title mb-4" : "sr-only")}>{get("q") ? `نتائج «${get("q")}»` : title || "منتجات وصلة"}</h1>
      <input ref={imgRef} type="file" accept="image/*" hidden onChange={onImage} />

      {facets.categories?.length > 0 && (
        <div className="mb-3 mt-1">
          <div className={cx("no-scrollbar -mx-3 flex gap-2 overflow-x-auto px-3 pb-1 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0", variant === "home" && "hidden")} role="tablist" aria-label="التصنيفات">
            {[{ id: "", name: "الكل", icon: "✨" }, ...facets.categories].map((c: any) => {
              const on = String(c.id) === get("category_id") || (!c.id && !get("category_id"));
              return (
                <button key={c.id || "all"} role="tab" aria-selected={on} onClick={() => setParams({ category_id: on ? "" : c.id, subcategory_id: "" })}
                  className={cx("shrink-0 rounded-full px-4 py-2 text-[13px] font-extrabold transition", on ? "bg-brand-deep text-white shadow-[inset_0_-3px_0_var(--gold)]" : "bg-white text-ink/75 ring-1 ring-line hover:text-brand hover:ring-brand/40")}>
                  {c.name}
                </button>
              );
            })}
          </div>
          {topCat?.children?.length > 0 && (
            <div className="no-scrollbar -mx-3 mt-2 flex gap-1.5 overflow-x-auto px-3 sm:mx-0 sm:flex-wrap sm:px-0">
              {topCat.children.map((ch: any) => <button key={ch.id} onClick={() => setParams({ subcategory_id: String(get("subcategory_id")) === String(ch.id) ? "" : ch.id })} className={cx("chip !min-h-8 shrink-0 !px-3 text-xs", String(get("subcategory_id")) === String(ch.id) && "chip-on")}>{ch.name}</button>)}
            </div>
          )}
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-[15rem_1fr]">
        {filtersOpen && <button aria-label="إغلاق الفلاتر" className="fixed inset-0 z-[90] bg-slate-900/50 lg:hidden" onClick={() => setFiltersOpen(false)} />}
        <aside className={cx("lg:sticky lg:top-24 lg:self-start", filtersOpen ? "fixed inset-x-0 bottom-0 z-[100] flex max-h-[88dvh] animate-pop flex-col rounded-t-3xl bg-card shadow-pop lg:static lg:max-h-none lg:rounded-none lg:bg-transparent lg:shadow-none" : "hidden lg:block")} aria-label="الفلاتر">
          <div className="flex flex-1 flex-col overflow-hidden rounded-[1.25rem] bg-white ring-1 ring-line lg:max-h-[calc(100dvh-11rem)]">
            <div className="flex items-center justify-between gap-2 bg-brand-deep px-3.5 py-2.5 text-white">
              <div className="flex items-center gap-2"><SlidersHorizontal size={17} className="text-gold" /><h3 className="text-[15px] font-extrabold">الفلاتر</h3>{active > 0 && <span className="grid size-5 place-items-center rounded-full bg-gold text-[10px] font-extrabold text-brand-deep">{active}</span>}</div>
              <div className="flex items-center gap-1"><button onClick={clearAll} className="btn btn-sm text-gold hover:bg-white/10">مسح الكل</button>
                <button onClick={() => setFiltersOpen(false)} aria-label="إغلاق" className="grid size-8 place-items-center rounded-full hover:bg-white/10 lg:hidden"><X size={18} /></button></div>
            </div>
            <div className="flex-1 overflow-y-auto px-3.5 py-0.5">{FiltersPanel}</div>
            <div className="border-t border-line p-3 lg:hidden"><button className="btn btn-gold btn-block !rounded-full" onClick={() => setFiltersOpen(false)}>عرض النتائج ({meta.total ?? 0})</button></div>
          </div>
        </aside>

        <div className="min-w-0">
          <div className="mb-3 flex items-end gap-3 border-b border-line">
          <div className="no-scrollbar -ms-3 flex min-w-0 flex-1 gap-0.5 overflow-x-auto ps-3 sm:ms-0 sm:ps-0" role="tablist" aria-label="عرض حسب">
            {QUICK_SECTIONS.filter((k) => k === "all" || sections[k]).map((k) => {
              const on = section === k && !imgMode.active;
              return (
                <button key={k} role="tab" aria-selected={on} onClick={() => pickSection(k)}
                  className={cx("relative shrink-0 px-3 pb-2.5 pt-1 text-[13.5px] font-extrabold transition", on ? "text-brand-deep" : "text-muted hover:text-ink")}>
                  {k === "all" ? "الكل" : sections[k]}
                  <span className={cx("absolute inset-x-2 -bottom-px h-[3px] rounded-full bg-gold transition", on ? "opacity-100" : "opacity-0")} />
                </button>
              );
            })}
          </div>
          <div className="hidden shrink-0 items-center gap-3 pb-1.5 lg:flex">
            <p className="text-[13px] font-bold text-muted"><b className="text-ink">{imgMode.active ? products.length : meta.total ?? 0}</b> منتج</p>
            <select aria-label="الترتيب" className="select !w-auto !min-w-0 !rounded-full !border-line !bg-white !py-1 !ps-3.5 !pe-8 !text-[12.5px] font-bold" value={get("sort") || "newest"} onChange={(e) => setParams({ sort: e.target.value === "newest" ? "" : e.target.value })}>
              {Object.entries(sorts).map(([k, l]) => <option key={k} value={k}>{l as string}</option>)}
            </select>
          </div>
          </div>
          <div className="mb-3 flex flex-wrap items-center gap-2 lg:hidden">
            <button onClick={() => setFiltersOpen(true)} className="flex items-center gap-1.5 rounded-full bg-brand-deep px-4 py-2 text-[13px] font-extrabold text-white lg:hidden"><SlidersHorizontal size={15} /> فلاتر{active > 0 && <span className="grid size-5 place-items-center rounded-full bg-gold text-[10px] text-brand-deep">{active}</span>}</button>
            <p className="text-[13px] font-bold text-muted"><b className="text-ink">{imgMode.active ? products.length : meta.total ?? 0}</b> منتج</p>
            <div className="ms-auto flex items-center gap-2">
              <label className="sr-only" htmlFor="sort">الترتيب</label>
              <select id="sort" className="select !w-auto !min-w-0 !rounded-full !border-line !bg-white !py-1.5 !ps-4 !pe-8 !text-[12.5px] font-bold" value={get("sort") || "newest"} onChange={(e) => setParams({ sort: e.target.value === "newest" ? "" : e.target.value })}>
                {Object.entries(sorts).map(([k, l]) => <option key={k} value={k}>{l as string}</option>)}
              </select>
            </div>
          </div>

          {activeChips().length > 0 && (
            <div className="mb-3 flex flex-wrap gap-1.5">
              {activeChips().map((c) => (
                <button key={c.k} onClick={() => c.k === "price" ? setParams({ min_price: "", max_price: "" }) : setParams({ [c.k]: "", ...(c.k === "category_id" ? { subcategory_id: "" } : {}) })} className="badge !py-1.5 bg-gold-soft text-brand-deep ring-1 ring-gold/60 hover:bg-gold">{c.label} <X size={12} /></button>
              ))}
            </div>
          )}

          {imgMode.active && (
            <div className="mb-3 flex items-center gap-2 rounded-xl bg-brand-soft px-3.5 py-2.5 text-sm font-bold text-brand-strong">
              <Camera size={16} /> نتائج البحث بالصورة
              <button className="ms-auto underline" onClick={() => setImgMode({ active: false, busy: false, error: "" })}>إلغاء</button>
            </div>
          )}
          {imgMode.error && <p className="mb-3 text-sm font-bold text-danger">{imgMode.error}</p>}

          {loading || imgMode.busy ? <ProductGridSkeleton n={variant === "home" ? 8 : 12} /> : products.length === 0 ? (
            <EmptyState icon="🔎" title="ما في نتائج بهالفلاتر" text="جرّبي تغيير البحث أو إزالة بعض الفلاتر." action={<button className="btn btn-primary" onClick={clearAll}>مسح الفلاتر</button>} />
          ) : (
            <div className="grid grid-cols-2 gap-x-2.5 gap-y-5 sm:grid-cols-3 sm:gap-x-4 xl:grid-cols-4">
              {products.map((p, i) => <ProductCard key={p.id} product={p} match={p._match} priority={i < 4} />)}
            </div>
          )}

          {!imgMode.active && <Pagination page={page} last={meta.last_page || 1} onChange={(n) => { setParams({ page: n }, false); topRef.current?.scrollIntoView({ behavior: "smooth" }); }} />}
        </div>
      </div>
    </section>
  );
}

function PriceInput({ value, placeholder, onCommit }: { value: string; placeholder: string; onCommit: (v: string) => void }) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  return (
    <input className="input !px-2.5 !py-1.5 text-center text-[13px]" inputMode="numeric" placeholder={placeholder} value={v}
      onChange={(e) => setV(e.target.value.replace(/[^\d]/g, ""))} onBlur={() => v !== value && onCommit(v)} onKeyDown={(e) => e.key === "Enter" && onCommit(v)} />
  );
}

function ShopSearch({ value, onSearch, onImage }: { value: string; onSearch: (q: string) => void; onImage: () => void }) {
  const [q, setQ] = useState(value);
  const [open, setOpen] = useState(false);
  const [sugg, setSugg] = useState<any>({ suggestions: [], products: [] });
  const [recent, setRecent] = useState<string[]>([]);
  const [trending, setTrending] = useState<any[]>([]);
  const ref = useOutsideClick<HTMLDivElement>(() => setOpen(false));
  const dq = useDebounced(q, 220);
  useEffect(() => setQ(value), [value]);
  useEffect(() => { setRecent(getRecentSearches()); api.get("/v1/catalog/trending-searches").then((d) => setTrending(d.data || [])).catch(() => {}); }, []);
  useEffect(() => { if (dq.trim().length) api.get("/v1/catalog/suggestions", { q: dq.trim() }).then(setSugg).catch(() => {}); else setSugg({ suggestions: [], products: [] }); }, [dq]);
  const run = (term: string) => { setQ(term); setOpen(false); if (term.trim()) setRecent(pushRecentSearch(term)); onSearch(term.trim()); };
  return (
    <div className="mb-3" ref={ref} onKeyDown={(e) => e.key === "Escape" && setOpen(false)}>
      <div className="relative">
        <form onSubmit={(e) => { e.preventDefault(); run(q); }} className="card flex h-12 items-center gap-1 !rounded-full ps-4 pe-1.5 focus-within:ring-4 focus-within:ring-brand/15">
          <Search size={18} className="text-muted" />
          <input type="search" value={q} onChange={(e) => { setQ(e.target.value); setOpen(true); if (!e.target.value) onSearch(""); }} onFocus={() => setOpen(true)} placeholder="ابحثي في منتجات وصلة…" aria-label="بحث" autoComplete="off" className="h-full min-w-0 flex-1 bg-transparent px-2 text-sm outline-none" />
          {q && <button type="button" aria-label="مسح" onClick={() => { setQ(""); onSearch(""); }} className="grid size-8 place-items-center rounded-full text-muted hover:bg-brand-soft"><X size={16} /></button>}
          <button type="button" onClick={onImage} title="بحث بالصورة" aria-label="بحث بالصورة" className="grid size-9 place-items-center rounded-full text-brand hover:bg-brand-soft"><Camera size={18} /></button>
          <button type="submit" className="btn btn-primary !min-h-9 !rounded-full px-5 text-sm">بحث</button>
        </form>
        {open && (sugg.suggestions?.length || recent.length || trending.length || sugg.products?.length) > 0 && (
          <div className="card absolute inset-x-0 top-[calc(100%+6px)] z-40 max-h-[60dvh] animate-pop space-y-3 overflow-y-auto p-3 shadow-pop">
            {sugg.suggestions?.length > 0 && <div><p className="mb-1 text-xs font-extrabold text-muted">اقتراحات</p>{sugg.suggestions.map((s: string) => <button key={s} onClick={() => run(s)} className="block w-full rounded-lg px-2.5 py-1.5 text-start text-sm font-bold hover:bg-brand-soft">{s}</button>)}</div>}
            {sugg.products?.length > 0 && <div><p className="mb-1 text-xs font-extrabold text-muted">منتجات</p>{sugg.products.map((p: any) => (
              <Link key={p.id} href={productUrl(p.id)} className="flex items-center gap-2.5 rounded-lg px-2 py-1.5 hover:bg-brand-soft">
                {p.image && /* eslint-disable-next-line @next/next/no-img-element */ <img src={p.image} alt="" className="size-9 rounded-lg object-cover" />}<span className="line-clamp-1 text-sm font-bold">{p.name}</span></Link>))}</div>}
            {recent.length > 0 && <div><div className="mb-1 flex items-center justify-between"><p className="flex items-center gap-1 text-xs font-extrabold text-muted"><Clock size={12} /> عمليات بحث أخيرة</p><button className="text-xs font-bold text-brand" onClick={() => setRecent(clearRecentSearches())}>حذف الكل</button></div>
              <div className="flex flex-wrap gap-1.5">{recent.map((r) => <span key={r} className="chip !min-h-8 !py-1"><button onClick={() => run(r)}>{r}</button><button aria-label="حذف" onClick={() => setRecent(removeRecentSearch(r))}><X size={12} /></button></span>)}</div></div>}
            {trending.length > 0 && <div><p className="mb-1 flex items-center gap-1 text-xs font-extrabold text-muted"><Flame size={12} /> الأكثر بحثاً</p>
              <div className="flex flex-wrap gap-1.5">{trending.map((t) => <button key={t.query} onClick={() => run(t.query)} className="chip !min-h-8 !py-1"><TrendingUp size={12} />{t.query}</button>)}</div></div>}
          </div>
        )}
      </div>
    </div>
  );
}
