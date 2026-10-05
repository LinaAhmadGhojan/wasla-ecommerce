"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Check, FileText, MessageSquareHeart, PackageCheck, Phone, RotateCcw, Undo2, UserRound } from "lucide-react";
import { api, ApiError, errMsg, toForm } from "@/lib/api";
import { cx, dateAr, formatSyp, stars } from "@/lib/format";
import { useAuth, useConfig, useToast } from "@/components/providers";
import { EmptyState, Img, Modal, PageLoader, RatingInput, Stepper } from "@/components/ui";

const TrackingMap = dynamic(() => import("./TrackingMap").then((m) => m.TrackingMap), { ssr: false, loading: () => <div className="skeleton h-[300px]" /> });

const FIT = { too_small: "ضيق جداً", perfect: "مناسب", too_large: "واسع جداً" } as Record<string, string>;
const LIVE = ["pending", "preparing", "shipped", "out_for_delivery"];

export function OrderTrack({ id }: { id: string }) {
  const { user, ready } = useAuth();
  const cfg = useConfig();
  const toast = useToast();
  const router = useRouter();
  const [t, setT] = useState<any>(null);
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(true);
  const [cancel, setCancel] = useState({ open: false, reason: "", busy: false });
  const [otp, setOtp] = useState("");
  const [proof, setProof] = useState<{ file: File | null; code: string; busy: boolean }>({ file: null, code: "", busy: false });
  const [panel, setPanel] = useState<"" | "review" | "return">("");
  const [reviewables, setReviewables] = useState<any>(null);
  const [rf, setRf] = useState<Record<number, any>>({});
  const [returns, setReturns] = useState<any>(null);
  const [mine, setMine] = useState<any[]>([]);
  const [rt, setRt] = useState<Record<number, any>>({});
  const [busyId, setBusyId] = useState<number | null>(null);
  const timer = useRef<any>(null);

  const load = useCallback(async (quiet = false) => {
    try { setT(await api.get(`/orders/${id}/tracking`)); setErr(""); } catch (e) { if (!quiet) setErr(e instanceof ApiError && e.status === 404 ? "ما لقينا هالطلب." : errMsg(e)); } finally { setLoading(false); }
  }, [id]);
  useEffect(() => { if (ready && user) load(); else if (ready) setLoading(false); }, [ready, user, load]);
  useEffect(() => {
    if (!t || !LIVE.includes(t.status)) return;
    timer.current = setInterval(() => load(true), 20000);
    return () => clearInterval(timer.current);
  }, [t?.status, load]); // eslint-disable-line react-hooks/exhaustive-deps

  const delivered = t?.status === "delivered";
  useEffect(() => {
    if (!user || !t) return;
    api.get(`/v1/orders/${id}/return-exchange-requests`).then((d) => setMine(d.data || [])).catch(() => {});
  }, [user, t?.status, id]); // eslint-disable-line react-hooks/exhaustive-deps

  async function openPanel(p: "review" | "return") {
    setPanel(panel === p ? "" : p);
    if (p === "review" && !reviewables) api.get(`/v1/orders/${id}/reviewable-items`).then(setReviewables).catch(() => setReviewables({ items: [], rewards: {} }));
    if (p === "return" && !returns) api.get(`/v1/orders/${id}/return-exchange-items`).then(setReturns).catch(() => setReturns({ items: [], defaults: {} }));
  }
  useEffect(() => { if (window.location.hash === "#returns" && delivered) openPanel("return"); }, [delivered]); // eslint-disable-line react-hooks/exhaustive-deps

  async function doCancel() {
    if (cancel.reason.trim().length < 3) return toast("اكتبي سبب الإلغاء (3 أحرف على الأقل)", "err");
    setCancel((c) => ({ ...c, busy: true }));
    try { await api.post(`/orders/${id}/cancel`, { reason: cancel.reason.trim() }); toast("تم إلغاء الطلب", "info"); setCancel({ open: false, reason: "", busy: false }); load(); } catch (e) { toast(errMsg(e), "err"); setCancel((c) => ({ ...c, busy: false })); }
  }
  async function reorder() {
    try { const d = await api.post(`/orders/${id}/reorder`); toast(d.message); window.dispatchEvent(new CustomEvent("wasla-cart-changed")); if (d.added_count) router.push("/cart"); } catch (e) { toast(errMsg(e), "err"); }
  }
  async function verify() {
    try { await api.post(`/orders/${id}/verify-otp`, { otp }); toast("تم التحقق من رمز الاستلام"); setOtp(""); load(); } catch (e) { toast(errMsg(e), "err"); }
  }
  async function sendProof(e: React.FormEvent) {
    e.preventDefault();
    if (!proof.file && !proof.code.trim()) return toast("ارفعي الوصل أو أدخلي الكود", "err");
    setProof((p) => ({ ...p, busy: true }));
    try { const d = await api.post(`/orders/${id}/receipt`, toForm({ receipt: proof.file, transfer_code: proof.code.trim() })); toast(d.message); setProof({ file: null, code: "", busy: false }); load(); } catch (x) { toast(errMsg(x), "err"); setProof((p) => ({ ...p, busy: false })); }
  }
  async function submitReview(item: any) {
    const f = rf[item.order_item_id] || { rating: 5 };
    if (!f.body?.trim() && !f.images?.length && !f.video) return toast("اكتبي تعليقاً أو ارفعي صورة/فيديو", "err");
    setBusyId(item.order_item_id);
    try {
      const d = await api.post("/v1/reviews", toForm({ order_item_id: item.order_item_id, rating: f.rating || 5, body: f.body, fit_feedback: f.fit, images: f.images, video: f.video }));
      toast(d.message); setReviewables({ ...reviewables, items: reviewables.items.filter((x: any) => x.order_item_id !== item.order_item_id) });
    } catch (e) { toast(errMsg(e), "err"); } finally { setBusyId(null); }
  }
  async function submitReturn(item: any) {
    const f = rt[item.order_item_id];
    if (!f?.type) return toast("اختاري نوع الطلب (إرجاع أو استبدال)", "err");
    if (f.type === "exchange" && !f.exchange_variant_id) return toast("اختاري المقاس الجديد", "err");
    setBusyId(item.order_item_id);
    try {
      const d = await api.post("/v1/return-exchange-requests", toForm({ order_item_id: item.order_item_id, type: f.type, quantity: f.quantity || 1, reason: f.reason, notes: f.notes,
        pickup_at: f.pickup_at ? new Date(f.pickup_at).toISOString() : undefined, pickup_address: f.pickup_address, exchange_variant_id: f.exchange_variant_id, refund_method: f.type === "return" ? f.refund_method || "store_credit" : undefined, images: f.images }));
      toast(d.message); setReturns(null); openPanel("return"); setPanel("return");
      api.get(`/v1/orders/${id}/return-exchange-requests`).then((r) => setMine(r.data || []));
    } catch (e) { toast(errMsg(e), "err"); } finally { setBusyId(null); }
  }

  if (!ready || loading) return <PageLoader text="جاري تحميل التتبع…" />;
  if (!user) return <div className="wrap py-10"><EmptyState icon="🔐" title="سجّلي الدخول لتتبع طلبك" action={<Link href={`/login?redirect=/orders/${id}/track`} className="btn btn-primary">دخول</Link>} /></div>;
  if (err || !t) return <div className="wrap py-10"><EmptyState icon="😕" title={err || "تعذّر تحميل الطلب"} action={<Link href="/my-requests" className="btn btn-primary">طلباتي</Link>} /></div>;

  const pay = t.payment;
  const rewards = reviewables?.rewards || {};
  const failed = ["cancelled", "returned", "failed_delivery"].includes(t.status_key);
  const tone = t.status_key === "delivered" ? "from-emerald-600 to-emerald-800" : failed ? "from-rose-600 to-rose-800" : "from-brand to-brand-deep";

  return (
    <div className="wrap max-w-4xl space-y-4 py-5 sm:py-8">
      {/* hero */}
      <section className={cx("relative overflow-hidden rounded-3xl bg-gradient-to-br p-5 text-white shadow-pop sm:p-7", tone)}>
        <span className="absolute -end-12 -top-14 size-52 rounded-full bg-white/10" />
        <div className="relative">
          <p className="text-xs font-bold text-white/80">طلب #{t.order_id}{t.tracking_number && <> · تتبع: <span className="ltr font-extrabold">{t.tracking_number}</span></>}{t.sources && <> · {t.sources}</>}</p>
          <h1 className="mt-1.5 text-2xl font-extrabold sm:text-3xl">{t.where_now || t.status_label}</h1>
          {t.estimated_delivery?.minutes_remaining ? <p className="mt-1 text-sm font-bold text-white/90">الوصول خلال حوالي {t.estimated_delivery.minutes_remaining} دقيقة</p> : t.estimated_delivery?.eta_label && !failed && delivered === false ? <p className="mt-1 text-sm font-bold text-white/90">التوصيل المتوقع: {t.estimated_delivery.eta_label}</p> : null}
          {!failed && <div className="mt-4"><div className="h-2.5 overflow-hidden rounded-full bg-white/25"><div className="h-full rounded-full bg-white transition-all duration-700" style={{ width: `${t.progress_percent}%` }} /></div><p className="mt-1.5 text-xs font-bold text-white/85">{t.progress_percent}% من مسار التوصيل</p></div>}
          <div className="mt-4 flex flex-wrap gap-2">
            <Link href={`/orders/${id}/invoice`} className="btn btn-white btn-sm"><FileText size={15} /> الفاتورة</Link>
            {t.can_reorder && <button className="btn btn-sm bg-white/15 text-white hover:bg-white/25" onClick={reorder}><RotateCcw size={15} /> اطلبي مجدداً</button>}
            {t.can_cancel && <button className="btn btn-sm bg-rose-500 text-white hover:bg-rose-600" onClick={() => setCancel({ ...cancel, open: true })}>إلغاء الطلب</button>}
          </div>
        </div>
      </section>

      {t.live_location && <section className="card overflow-hidden p-2"><TrackingMap live={t.live_location} /></section>}

      {!failed && <section className="card card-pad"><h2 className="mb-4 text-sm font-extrabold text-muted">مراحل الطلب</h2><Stepper steps={t.status_steps} /></section>}

      <div className="grid gap-4 md:grid-cols-2">
        {t.logistics?.length > 0 && !failed && (
          <section className="card card-pad"><h2 className="mb-3 font-extrabold">مسار الشحن</h2>
            <ul className="space-y-3">{t.logistics.map((s: any) => (
              <li key={s.key} className="flex gap-3"><span className={cx("mt-0.5 grid size-6 shrink-0 place-items-center rounded-full border-2 text-xs", s.done ? "border-brand bg-brand text-white" : s.current ? "border-brand text-brand" : "border-line text-transparent")}>{s.done ? <Check size={13} strokeWidth={3} /> : "·"}</span>
                <div><p className={cx("text-sm font-extrabold", !s.done && !s.current && "text-muted")}>{s.label}</p><p className="text-xs text-muted">{s.done && s.at ? dateAr(s.at, true) : s.current ? "قيد التنفيذ" : ""}</p></div></li>))}</ul></section>
        )}

        <div className="space-y-4">
          {pay && pay.status !== "paid" && (
            <section className="card card-pad space-y-2.5 border-amber-300 bg-amber-50/60">
              <div className="flex items-center gap-2.5">{pay.icon && /* eslint-disable-next-line @next/next/no-img-element */ <img src={pay.icon} alt="" className="size-9 rounded-lg object-contain" />}<h2 className="font-extrabold">الدفع · {pay.method_label}</h2><span className="badge badge-warn ms-auto">بانتظار التأكيد</span></div>
              {pay.account_hint && <p className="text-sm font-extrabold text-brand-strong">{pay.account_hint}</p>}
              {pay.instructions && <p className="text-xs leading-relaxed text-muted">{pay.instructions}</p>}
              {pay.transfer_code && <p className="text-sm font-bold text-success">الكود المرسل: <code className="ltr rounded bg-white px-1.5">{pay.transfer_code}</code></p>}
              {pay.has_receipt && <p className="text-sm font-bold text-success">تم رفع الوصل {pay.receipt_url && <a href={pay.receipt_url} target="_blank" rel="noreferrer" className="underline">عرض</a>}</p>}
              <form onSubmit={sendProof} className="space-y-2">
                {(pay.allows_receipt || pay.needs_receipt) && <input type="file" accept="image/*" className="input" onChange={(e) => setProof({ ...proof, file: e.target.files?.[0] || null })} />}
                <input className="input ltr text-start" placeholder="كود التحويل / العملية" value={proof.code} onChange={(e) => setProof({ ...proof, code: e.target.value })} />
                <button className="btn btn-primary btn-sm" disabled={proof.busy}>{proof.busy ? "…" : "حفظ الإثبات"}</button>
              </form>
            </section>
          )}
          {pay?.status === "paid" && <section className="card card-pad flex items-center gap-2.5 bg-emerald-50 font-extrabold text-emerald-800"><PackageCheck size={20} /> تم تأكيد الدفع ✓ · {pay.method_label}</section>}

          {t.delivery_otp && !delivered && (
            <section className="card card-pad text-center"><p className="text-xs font-extrabold text-muted">رمز الاستلام (OTP)</p>
              <p className="ltr my-1.5 text-4xl font-extrabold tracking-[0.35em] text-brand-strong">{t.delivery_otp}</p>
              <p className="text-xs text-muted">أعطي هذا الرمز للمندوب عند الاستلام · جهّزي التوقيع</p>
              {!t.otp_verified && <div className="mt-3 flex gap-2"><input className="input text-center" inputMode="numeric" placeholder="أو أكّدي الرمز هنا" value={otp} onChange={(e) => setOtp(e.target.value.replace(/\D/g, ""))} /><button className="btn btn-soft" onClick={verify}>تأكيد</button></div>}
              {t.otp_verified && <p className="mt-2 text-sm font-bold text-success">✓ تم التحقق من الرمز</p>}</section>
          )}

          {t.driver && <section className="card card-pad flex items-center gap-3"><span className="grid size-11 place-items-center rounded-full bg-brand-soft text-brand"><UserRound size={22} /></span><div className="flex-1"><p className="text-xs text-muted">المندوب</p><p className="font-extrabold">{t.driver.name}</p></div>{t.driver.phone && <a href={`tel:${t.driver.phone}`} className="btn btn-primary btn-sm"><Phone size={14} /> اتصال</a>}</section>}
          {t.failure_label && <section className="card card-pad bg-rose-50 text-sm font-bold text-rose-800">سبب آخر محاولة فاشلة: {t.failure_label}</section>}
          {t.cancellation_reason && <section className="card card-pad bg-rose-50 text-sm font-bold text-rose-800">سبب الإلغاء: {t.cancellation_reason}</section>}
        </div>
      </div>

      <section className="card card-pad"><h2 className="mb-4 font-extrabold">المنتجات</h2>
        <ul className="divide-y divide-line/70">{t.items.map((i: any, k: number) => <li key={k} className="flex items-center gap-3 py-2.5"><Img src={i.image} alt="" className="size-14 rounded-xl object-cover" /><div className="flex-1 text-sm"><p className="line-clamp-2 font-bold">{i.name}</p><p className="text-xs text-muted">{i.source} · × {i.quantity}</p></div></li>)}</ul></section>

      <section className="card card-pad"><h2 className="mb-4 font-extrabold">سجل الطلب</h2>
        <ol className="relative space-y-4 border-s-2 border-brand-soft ps-5">
          {[...t.timeline].reverse().map((e: any, i: number) => (
            <li key={i} className="relative"><span className={cx("absolute -start-[1.72rem] top-1 size-3 rounded-full ring-4 ring-white", i === 0 ? "bg-brand" : "bg-brand/40")} />
              <p className="text-sm font-extrabold">{e.title}</p><p className="text-xs text-muted">{dateAr(e.at, true)}</p>{e.note && <p className="mt-0.5 text-xs text-ink/70">{e.note}</p>}</li>))}
        </ol>
        {(t.signature_url || t.proof_photo_url) && <div className="mt-4 flex flex-wrap gap-2">{t.signature_url && <a className="btn btn-outline btn-sm" href={t.signature_url} target="_blank" rel="noreferrer">عرض التوقيع</a>}{t.proof_photo_url && <a className="btn btn-outline btn-sm" href={t.proof_photo_url} target="_blank" rel="noreferrer">إثبات الاستلام</a>}</div>}
      </section>

      {/* review panel */}
      {delivered && (
        <section className="card overflow-hidden">
          <button onClick={() => openPanel("review")} aria-expanded={panel === "review"} className="flex w-full items-center gap-3 p-4 text-start hover:bg-brand-tint"><span className="grid size-11 place-items-center rounded-2xl bg-amber-100 text-amber-600"><MessageSquareHeart size={22} /></span>
            <span className="flex-1"><b className="block">قيّمي منتجاتك</b><small className="text-muted">{reviewables ? (reviewables.items.length ? `${reviewables.items.length} منتج بانتظار تقييمك · رصيد مكافأة` : "تم تقييم كل المنتجات — شكراً!") : "بعد الاستلام يمكنك التقييم وكسب رصيد"}</small></span></button>
          {panel === "review" && reviewables?.items?.length > 0 && (
            <div className="space-y-3 border-t border-line bg-brand-tint p-4">
              <p className="text-xs font-extrabold text-brand-strong">مكافأة: {Number(rewards.text_syp || 0).toLocaleString("en-US")} ل.س للنص · {Number(rewards.with_photo_syp || 0).toLocaleString("en-US")} ل.س مع صورة/فيديو</p>
              {reviewables.items.map((item: any) => { const f = rf[item.order_item_id] || { rating: 5 }; const set = (p: any) => setRf({ ...rf, [item.order_item_id]: { ...f, ...p } }); return (
                <div key={item.order_item_id} className="card card-pad space-y-3">
                  <div className="flex items-center gap-3"><Img src={item.image} alt="" className="size-14 rounded-xl object-cover" /><div><b className="text-sm">{item.product_name}</b>{item.product_url && <Link href={item.product_url} className="block text-xs font-bold text-brand">عرض المنتج</Link>}</div></div>
                  <RatingInput value={f.rating || 5} onChange={(n) => set({ rating: n })} />
                  <div className="flex flex-wrap gap-1.5">{Object.entries(FIT).map(([k, l]) => <button key={k} className={cx("chip", f.fit === k && "chip-on")} onClick={() => set({ fit: f.fit === k ? "" : k })}>{l}</button>)}</div>
                  <textarea className="textarea !min-h-16" rows={2} placeholder="اكتبي رأيك…" value={f.body || ""} onChange={(e) => set({ body: e.target.value })} />
                  <div className="grid gap-2 sm:grid-cols-2"><label><span className="label">صور (حتى 5)</span><input type="file" multiple accept="image/*" className="input" onChange={(e) => set({ images: Array.from(e.target.files || []).slice(0, 5) })} /></label>
                    <label><span className="label">فيديو (اختياري)</span><input type="file" accept="video/mp4,video/webm,video/quicktime" className="input" onChange={(e) => set({ video: e.target.files?.[0] })} /></label></div>
                  <button className="btn btn-primary" disabled={busyId === item.order_item_id} onClick={() => submitReview(item)}>{busyId === item.order_item_id ? "جاري الإرسال…" : "نشر التقييم + رصيد"}</button>
                </div>); })}
            </div>)}
        </section>
      )}

      {/* returns */}
      {(delivered || mine.length > 0) && (
        <section id="returns" className="card overflow-hidden scroll-mt-28">
          <button onClick={() => openPanel("return")} aria-expanded={panel === "return"} className="flex w-full items-center gap-3 p-4 text-start hover:bg-brand-tint"><span className="grid size-11 place-items-center rounded-2xl bg-sky-100 text-sky-600"><Undo2 size={22} /></span>
            <span className="flex-1"><b className="block">إرجاع / استبدال / استرداد</b><small className="text-muted">{returns?.items?.length ? `خلال ${returns.defaults?.return_days || 7} أيام من الاستلام` : mine.length ? "تتبّعي طلبات الإرجاع أدناه" : "حسب سياسة المنتج من الاستلام"}</small></span></button>
          {panel === "return" && (
            <div className="space-y-4 border-t border-line bg-brand-tint p-4">
              {returns && !returns.items.length && !mine.length && <p className="text-sm text-muted">ما في أصناف قابلة حالياً أو انتهت المدة.</p>}
              {returns?.items?.map((item: any) => { const f = rt[item.order_item_id] || { quantity: 1 }; const set = (p: any) => setRt({ ...rt, [item.order_item_id]: { ...f, ...p } }); return (
                <div key={item.order_item_id} className="card card-pad space-y-3">
                  <div className="flex items-center gap-3"><Img src={item.image} alt="" className="size-14 rounded-xl object-cover" /><div className="text-sm"><b>{item.product_name}</b>{item.from_size_label && <p className="text-xs text-muted">المقاس الحالي: {item.from_size_label}</p>}<p className="text-xs font-bold text-brand">{item.return?.policy?.label || item.exchange?.policy?.label}</p></div></div>
                  <div className="flex flex-wrap gap-2">{item.return?.eligible && <button className={cx("chip", f.type === "return" && "chip-on")} onClick={() => set({ type: "return" })}>إرجاع</button>}{item.exchange?.eligible && <button className={cx("chip", f.type === "exchange" && "chip-on")} onClick={() => set({ type: "exchange" })}>استبدال</button>}</div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label><span className="label">الكمية</span><input type="number" className="input" min={1} max={item.quantity} value={f.quantity || 1} onChange={(e) => set({ quantity: Number(e.target.value) || 1 })} /></label>
                    <label><span className="label">السبب</span><select className="select" value={f.reason || ""} onChange={(e) => set({ reason: e.target.value })}><option value="">اختاري السبب</option>{Object.entries(returns.defaults?.reasons || {}).map(([k, l]) => <option key={k} value={k}>{l as string}</option>)}</select></label>
                  </div>
                  <textarea className="textarea !min-h-14" rows={2} placeholder="تفاصيل إضافية…" value={f.notes || ""} onChange={(e) => set({ notes: e.target.value })} />
                  <label><span className="label">صور المنتج</span><input type="file" multiple accept="image/*" className="input" onChange={(e) => set({ images: Array.from(e.target.files || []).slice(0, 5) })} /></label>
                  {f.type === "exchange" && <div><p className="label">اختاري المقاس الجديد ({item.from_size_label || "الحالي"} ←)</p><div className="flex flex-wrap gap-1.5">{(item.exchange_sizes || []).filter((s: any) => s.available && !s.is_current).map((s: any) => <button key={s.id} className={cx("chip", Number(f.exchange_variant_id) === s.id && "chip-on")} onClick={() => set({ exchange_variant_id: s.id })}>{s.label}</button>)}</div></div>}
                  {f.type === "return" && <label><span className="label">طريقة الاسترداد</span><select className="select" value={f.refund_method || "store_credit"} onChange={(e) => set({ refund_method: e.target.value })}><option value="store_credit">رصيد المحفظة</option><option value="original">نفس طريقة الدفع</option><option value="bank">تحويل بنكي</option></select></label>}
                  <div className="grid gap-3 sm:grid-cols-2"><label><span className="label">موعد الاستلام (اختياري)</span><input type="datetime-local" className="input" value={f.pickup_at || ""} onChange={(e) => set({ pickup_at: e.target.value })} /></label>
                    <label><span className="label">عنوان الاستلام</span><input className="input" value={f.pickup_address || ""} onChange={(e) => set({ pickup_address: e.target.value })} /></label></div>
                  <button className="btn btn-primary" disabled={!f.type || busyId === item.order_item_id} onClick={() => submitReturn(item)}>{busyId === item.order_item_id ? "جاري الإرسال…" : "إرسال الطلب"}</button>
                </div>); })}
              {mine.length > 0 && <div className="space-y-3"><h3 className="font-extrabold">تتبع الإرجاع / الاسترداد</h3>{mine.map((r) => (
                <div key={r.id} className="card card-pad space-y-3"><div className="flex flex-wrap items-center justify-between gap-2"><b className="text-sm">{r.type_label} · {r.product_name}</b><span className="badge badge-brand">{r.track_status_label}</span></div>
                  {(r.from_size_label || r.exchange_size_label) && <p className="text-xs text-muted">{r.from_size_label} {r.exchange_size_label && `← ${r.exchange_size_label}`}</p>}
                  <Stepper steps={r.track_timeline} compact />
                  {r.refund && <div className="rounded-xl bg-brand-tint p-3"><p className="mb-2 text-xs font-extrabold">الاسترداد: {formatSyp(Math.round(r.refund.amount * cfg.currency.aed_to_syp))} · {r.refund.method_label}</p><Stepper steps={r.refund.steps} compact /></div>}</div>))}</div>}
            </div>)}
        </section>
      )}

      <div className="text-center"><Link href="/my-requests" className="btn btn-outline">كل طلباتي</Link></div>

      <Modal open={cancel.open} onClose={() => setCancel({ ...cancel, open: false })} title="إلغاء الطلب" size="sm"
        footer={<><button className="btn btn-ghost" onClick={() => setCancel({ ...cancel, open: false })}>رجوع</button><button className="btn btn-danger" disabled={cancel.busy} onClick={doCancel}>تأكيد الإلغاء</button></>}>
        {t.cancel_policy === "maybe" && <p className="mb-3 rounded-xl bg-amber-50 px-3 py-2 text-sm font-bold text-amber-900">الطلب قيد التجهيز — الإلغاء ممكن مع ذكر السبب.</p>}
        <textarea className="textarea" rows={3} placeholder="سبب الإلغاء…" value={cancel.reason} onChange={(e) => setCancel({ ...cancel, reason: e.target.value })} />
      </Modal>
    </div>
  );
}
