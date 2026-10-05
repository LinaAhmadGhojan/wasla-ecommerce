"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, Bookmark, ShoppingBag, Tag, Trash2, X } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { cx, formatSyp } from "@/lib/format";
import { getGuestCart, moveGuestToCart, removeGuestItem, saveGuestForLater, updateGuestQty, GuestItem } from "@/lib/local";
import { useAuth, useConfig, useToast } from "@/components/providers";
import { EmptyState, Img, PageLoader, QtyStepper } from "@/components/ui";

export type Line = {
  key: string; source: "server" | "guest"; raw: any; kind: "local" | "external" | "express"; name: string; image: string | null; href: string | null;
  meta: string; unitSyp: number; quantity: number; group: string; variants: any[]; outOfStock: boolean; lowStock: boolean; priceChanged: boolean; updating?: boolean;
};

const variantLabel = (v: any) => (v.metadata?.color_name || v.metadata?.size ? [v.metadata.color_name, v.metadata.size || v.option_value].filter(Boolean).join(" · ") : `${v.option_name}: ${v.option_value}`);

export function useCartLines() {
  const cfg = useConfig();
  const { token, ready } = useAuth();
  const [server, setServer] = useState<any[]>([]);
  const [savedServer, setSavedServer] = useState<any[]>([]);
  const [guest, setGuest] = useState<GuestItem[]>([]);
  const [alerts, setAlerts] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setGuest(getGuestCart());
    if (token) {
      try {
        const d = await api.get("/cart");
        setServer(d.items || []); setSavedServer(d.saved_for_later || []); setAlerts(d.meta?.alerts || []);
      } catch { setServer([]); setSavedServer([]); }
    } else { setServer([]); setSavedServer([]); setAlerts([]); }
    setLoading(false);
  }, [token]);
  useEffect(() => { if (ready) load(); }, [ready, load]);
  useEffect(() => { const h = () => setGuest(getGuestCart()); window.addEventListener("wasla-cart-changed", h); return () => window.removeEventListener("wasla-cart-changed", h); }, []);

  const mapServer = useCallback((it: any): Line => {
    const v = it.variant, p = it.product;
    return {
      key: `s-${it.id}`, source: "server", raw: it, kind: "local", name: p?.name || "منتج", image: p?.image || null, href: `/product/${it.product_id}`,
      meta: v ? variantLabel(v) : "", unitSyp: cfg.syp(Number(it.unit_price_now ?? 0), p?.pricing_kind || "product"), quantity: it.quantity,
      group: p?.vendor?.store_name || "Wasla Store", variants: p?.variants || [], outOfStock: !!it.out_of_stock, lowStock: !!it.low_stock, priceChanged: !!it.price_changed,
    };
  }, [cfg]);
  const mapGuest = useCallback((it: GuestItem): Line => {
    if (it.type === "express")
      return { key: it.id, source: "guest", raw: it, kind: "express", name: it.product_name || "طبق", image: it.image || null, href: it.express_item_id ? `/express/items/${it.express_item_id}` : "/express",
        meta: [it.store_name, it.option_label].filter(Boolean).join(" · "), unitSyp: Number(it.unit_price || 0), quantity: it.quantity, group: it.store_name ? `🍽 ${it.store_name}` : "🍽 طلباتي", variants: [], outOfStock: false, lowStock: false, priceChanged: false };
    if (it.type === "external")
      return { key: it.id, source: "guest", raw: it, kind: "external", name: it.product_name || "منتج", image: it.image || null, href: null,
        meta: [it.color_name, it.size_name, it.sku ? `SKU ${it.sku}` : null].filter(Boolean).join(" · ") || `خارجي · ${it.platform?.name || "Store"}`,
        unitSyp: cfg.syp(Number(it.unit_price || 0), "raw"), quantity: it.quantity, group: `🌐 ${it.platform?.name || "خارجي"}`, variants: [], outOfStock: false, lowStock: false, priceChanged: false };
    const v = it.variant, p = it.product;
    return { key: it.id, source: "guest", raw: it, kind: "local", name: p?.name || "منتج", image: p?.image || null, href: `/product/${it.product_id}`, meta: v ? variantLabel(v) : "",
      unitSyp: cfg.syp(Number(it.unit_price || 0), p?.pricing_kind || "product"), quantity: it.quantity, group: p?.vendor?.store_name || "Wasla Store", variants: [], outOfStock: false, lowStock: false, priceChanged: false };
  }, [cfg]);

  const lines = useMemo(() => [...server.map(mapServer), ...guest.filter((g) => !g.saved_for_later).map(mapGuest)], [server, guest, mapServer, mapGuest]);
  const saved = useMemo(() => [...savedServer.map(mapServer), ...guest.filter((g) => g.saved_for_later).map(mapGuest)], [savedServer, guest, mapServer, mapGuest]);
  return { lines, saved, alerts, loading: loading || !ready, reload: load, setGuest };
}

export function CartView() {
  const cfg = useConfig();
  const toast = useToast();
  const { user } = useAuth();
  const { lines, saved, alerts, loading, reload } = useCartLines();
  const [coupon, setCoupon] = useState("");
  const [applied, setApplied] = useState<{ code: string; discountAed: number; name?: string } | null>(null);
  const [cMsg, setCMsg] = useState<{ t: string; err: boolean } | null>(null);
  const [cBusy, setCBusy] = useState(false);
  const [busyKey, setBusyKey] = useState("");

  const groups = useMemo(() => { const g: Record<string, Line[]> = {}; lines.forEach((l) => (g[l.group] ||= []).push(l)); return g; }, [lines]);
  const subtotal = lines.reduce((s, l) => s + l.unitSyp * l.quantity, 0);
  const discountSyp = applied ? cfg.syp(applied.discountAed, "product") : 0;
  const total = Math.max(0, subtotal - discountSyp);
  const blocking = lines.some((l) => l.outOfStock);
  const aedSubtotal = useMemo(() => lines.reduce((s, l) => s + (l.kind === "local" ? Number(l.raw.unit_price_now ?? l.raw.unit_price ?? 0) : l.kind === "external" ? Number(l.raw.unit_price || 0) : 0) * l.quantity, 0), [lines]);

  useEffect(() => { try { setCoupon(sessionStorage.getItem("wasla_coupon") || ""); } catch { /* ignore */ } }, []);
  const applyCoupon = useCallback(async (code: string, silent = false) => {
    if (!code.trim()) return;
    setCBusy(true); setCMsg(silent ? null : { t: "جاري التحقق…", err: false });
    try {
      const d = await api.get("/v1/coupons/preview", { code: code.trim(), subtotal: aedSubtotal || 1 });
      setApplied({ code: d.code, discountAed: Number(d.discount || 0), name: d.name });
      try { sessionStorage.setItem("wasla_coupon", d.code); } catch { /* ignore */ }
      setCoupon(d.code); setCMsg({ t: d.name ? `تم تطبيق: ${d.name}` : "تم تطبيق الكوبون.", err: false });
    } catch (e) { setApplied(null); try { sessionStorage.removeItem("wasla_coupon"); } catch { /* ignore */ } setCMsg({ t: e instanceof ApiError ? e.flat : "تعذّر التحقق من الكوبون.", err: true }); }
    finally { setCBusy(false); }
  }, [aedSubtotal]);
  useEffect(() => { if (!loading && coupon && !applied && aedSubtotal > 0) applyCoupon(coupon, true); }, [loading, aedSubtotal]); // eslint-disable-line react-hooks/exhaustive-deps

  async function act(l: Line, fn: () => Promise<void>) {
    setBusyKey(l.key);
    try { await fn(); await reload(); window.dispatchEvent(new CustomEvent("wasla-cart-changed")); } catch (e) { toast(e instanceof ApiError ? e.flat : "تعذّر تنفيذ العملية", "err"); } finally { setBusyKey(""); }
  }
  const setQty = (l: Line, q: number) => act(l, async () => { if (l.source === "guest") updateGuestQty(l.raw.id, q); else await api.patch(`/cart/items/${l.raw.id}`, { quantity: q }); });
  const remove = (l: Line) => act(l, async () => { if (l.source === "guest") removeGuestItem(l.raw.id); else await api.delete(`/cart/items/${l.raw.id}`); toast("تمت الإزالة", "info"); });
  const later = (l: Line) => act(l, async () => { if (l.source === "guest") saveGuestForLater(l.raw.id); else await api.post(`/cart/items/${l.raw.id}/save-for-later`); toast("حُفظ للاحقاً", "info"); });
  const back = (l: Line) => act(l, async () => { if (l.source === "guest") moveGuestToCart(l.raw.id); else await api.post(`/cart/items/${l.raw.id}/move-to-cart`); });
  const changeVariant = (l: Line, id: string) => act(l, async () => { await api.patch(`/cart/items/${l.raw.id}`, { variant_id: id ? Number(id) : null }); });

  if (loading) return <PageLoader text="جاري تحميل السلة…" />;
  const empty = !lines.length && !saved.length;
  const hasExpress = lines.some((l) => l.kind === "express");
  const hasStore = lines.some((l) => l.kind !== "express");

  return (
    <div className="wrap py-5 sm:py-8">
      <h1 className="h-title mb-4 flex items-center gap-2.5"><ShoppingBag className="text-brand" /> السلة {lines.length > 0 && <span className="badge badge-brand">{lines.reduce((s, l) => s + l.quantity, 0)} قطعة</span>}</h1>

      {alerts.length > 0 && (
        <div className="mb-4 space-y-2">{alerts.map((a, i) => (
          <div key={i} className={cx("flex items-center gap-2.5 rounded-xl px-4 py-2.5 text-sm font-bold", a.type === "out_of_stock" ? "bg-red-50 text-red-800" : a.type === "low_stock" ? "bg-amber-50 text-amber-900" : "bg-sky-50 text-sky-900")}><AlertTriangle size={17} /> {a.message}</div>))}</div>
      )}

      {empty ? (
        <EmptyState icon="🛒" title="سلتك فارغة" text="ابدأي بإضافة منتجات من المتجر أو من المطاعم القريبة." action={<div className="flex flex-wrap justify-center gap-2"><Link href="/shop" className="btn btn-primary">تصفّحي المنتجات</Link><Link href="/express" className="btn btn-outline">طلباتي — أكل</Link></div>} />
      ) : (
        <div className="grid items-start gap-5 lg:grid-cols-[1fr_22rem]">
          <div className="space-y-5">
            {Object.entries(groups).map(([name, items]) => (
              <section key={name} className="card overflow-hidden">
                <h2 className="border-b border-line bg-brand-tint px-4 py-2.5 text-sm font-extrabold">{name}</h2>
                <ul className="divide-y divide-line/70">
                  {items.map((l) => (
                    <li key={l.key} className={cx("flex gap-3 p-3.5 sm:gap-4", busyKey === l.key && "opacity-60", (l.outOfStock || l.priceChanged) && "bg-amber-50/50")}>
                      <Link href={l.href || "#"} className="block size-20 shrink-0 overflow-hidden rounded-2xl bg-brand-tint sm:size-24"><Img src={l.image} alt={l.name} className="size-full object-cover" fallback={l.kind === "express" ? "🍽️" : "🛍️"} /></Link>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-2">
                          {l.href ? <Link href={l.href} className="line-clamp-2 text-sm font-extrabold leading-snug hover:text-brand">{l.name}</Link> : <span className="line-clamp-2 text-sm font-extrabold">{l.name}</span>}
                          <button aria-label="حذف" onClick={() => remove(l)} className="grid size-8 shrink-0 place-items-center rounded-full text-muted hover:bg-red-50 hover:text-danger"><Trash2 size={16} /></button>
                        </div>
                        {l.meta && <p className="mt-0.5 text-xs text-muted">{l.meta}</p>}
                        <p className="mt-0.5 text-xs font-bold text-muted">{formatSyp(l.unitSyp)} للقطعة</p>
                        <div className="mt-1 flex flex-wrap gap-1.5">
                          {l.outOfStock && <span className="badge badge-bad">نفد من المخزون</span>}
                          {!l.outOfStock && l.lowStock && <span className="badge badge-warn">أوشك على النفاد</span>}
                          {l.priceChanged && <span className="badge badge-info">تغيّر السعر</span>}
                        </div>
                        {l.variants.length > 0 && l.source === "server" && (
                          <select className="select mt-2 !w-auto !py-1.5 !text-xs" value={l.raw.product_variant_id || ""} onChange={(e) => changeVariant(l, e.target.value)}>
                            <option value="">اختاري المقاس / الخيار</option>
                            {l.variants.map((v) => <option key={v.id} value={v.id} disabled={v.stock_qty <= 0}>{variantLabel(v)}{v.stock_qty <= 0 ? " (نفد)" : ""}</option>)}
                          </select>
                        )}
                        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
                          <QtyStepper value={l.quantity} onChange={(q) => setQty(l, q)} disabled={busyKey === l.key || l.outOfStock} />
                          <div className="text-end"><p className="text-base font-extrabold text-brand-strong">{formatSyp(l.unitSyp * l.quantity)}</p>
                            <button onClick={() => later(l)} className="flex items-center gap-1 text-[11px] font-extrabold text-brand hover:underline"><Bookmark size={12} /> حفظ للاحقاً</button></div>
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
            ))}

            {saved.length > 0 && (
              <section className="card overflow-hidden">
                <h2 className="border-b border-line bg-brand-tint px-4 py-2.5 text-sm font-extrabold">محفوظ للاحقاً ({saved.length})</h2>
                <ul className="divide-y divide-line/70">{saved.map((l) => (
                  <li key={l.key} className="flex items-center gap-3 p-3.5">
                    <Img src={l.image} alt={l.name} className="size-16 shrink-0 rounded-xl object-cover" />
                    <div className="min-w-0 flex-1"><p className="line-clamp-1 text-sm font-extrabold">{l.name}</p><p className="text-xs text-muted">{l.meta} · {formatSyp(l.unitSyp)}</p></div>
                    <button className="btn btn-soft btn-sm" onClick={() => back(l)}>أرجعيه للسلة</button>
                    <button aria-label="حذف" className="text-muted hover:text-danger" onClick={() => remove(l)}><X size={16} /></button>
                  </li>))}</ul>
              </section>
            )}
          </div>

          <aside className="card card-pad space-y-3 lg:sticky lg:top-24">
            <h2 className="text-lg font-extrabold">ملخص الطلب</h2>
            <div>
              <label className="label">كوبون الخصم</label>
              <div className="flex gap-2">
                <div className="relative flex-1"><Tag size={15} className="absolute start-3 top-1/2 -translate-y-1/2 text-muted" /><input className="input ltr !ps-9 text-start uppercase" placeholder="WASLA10" value={coupon} disabled={!!applied} onChange={(e) => setCoupon(e.target.value)} onKeyDown={(e) => e.key === "Enter" && applyCoupon(coupon)} /></div>
                {!applied ? <button className="btn btn-soft" disabled={cBusy} onClick={() => applyCoupon(coupon)}>تطبيق</button> : <button className="btn btn-ghost" onClick={() => { setApplied(null); setCoupon(""); setCMsg(null); try { sessionStorage.removeItem("wasla_coupon"); } catch { /* ignore */ } }}>إزالة</button>}
              </div>
              {cMsg && <p className={cx("mt-1.5 text-xs font-bold", cMsg.err ? "text-danger" : "text-success")}>{cMsg.t}</p>}
            </div>
            <div className="divider !my-2" />
            <div className="flex justify-between text-sm"><span className="text-muted">المجموع الفرعي</span><b>{formatSyp(subtotal)}</b></div>
            {applied && <div className="flex justify-between text-sm font-bold text-success"><span>خصم ({applied.code})</span><span>−{formatSyp(discountSyp)}</span></div>}
            <div className="flex justify-between text-sm"><span className="text-muted">الشحن</span><span className="text-xs font-bold text-muted">يُحسب عند الدفع</span></div>
            <div className="flex items-baseline justify-between border-t border-line pt-3"><span className="font-extrabold">الإجمالي</span><span className="text-2xl font-extrabold text-brand-strong">{formatSyp(total)}</span></div>
            {hasExpress && <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs font-bold text-amber-900">يحتوي طلبك على أطباق من «طلباتي» — تُحاسَب بالليرة مباشرة (دفع عند الاستلام) وتُرسل بطلب توصيل منفصل لكل مطعم.</p>}
            {hasStore && <Link href="/checkout" onClick={(e) => blocking && e.preventDefault()} aria-disabled={blocking} className={cx("btn btn-primary btn-lg btn-block", blocking && "pointer-events-none opacity-50")}>{hasExpress ? "إتمام طلب المتجر" : "متابعة للدفع"}</Link>}
            {hasExpress && <Link href="/checkout/express" className={cx("btn btn-lg btn-block", hasStore ? "btn-outline" : "btn-primary")}>إتمام طلب الأطباق</Link>}
            {blocking ? <p className="text-center text-xs font-bold text-danger">أزيلي المنتجات النافدة قبل إتمام الطلب.</p> : !user && <p className="text-center text-xs text-muted">تسجيل الدخول مطلوب فقط عند الدفع.</p>}
            <div className="flex flex-wrap justify-center gap-1.5 pt-1">{Object.entries(cfg.payments.icons).filter(([k]) => cfg.payments.methods[k]).map(([k, src]) => /* eslint-disable-next-line @next/next/no-img-element */ <img key={k} src={src} alt={cfg.payments.methods[k]} title={cfg.payments.methods[k]} className="h-6 w-auto rounded" />)}</div>
          </aside>
        </div>
      )}
    </div>
  );
}
