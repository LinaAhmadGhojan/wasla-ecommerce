"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Bike, Globe, Package, PartyPopper, Receipt, ShoppingBag } from "lucide-react";
import { api, ApiError, errMsg, toForm } from "@/lib/api";
import { cx, dateAr, formatSyp } from "@/lib/format";
import { useAuth, useConfig, useToast } from "@/components/providers";
import { EmptyState, Img, Modal, PageLoader, Tabs } from "@/components/ui";

const PR_TONE: Record<string, string> = { pending: "badge-info", under_review: "badge-info", quoted: "badge-warn", customer_approved: "badge-warn", paid: "badge-ok", purchasing: "badge-brand", purchased: "badge-ok", received: "badge-ok", cancelled: "badge-bad", rejected: "badge-bad" };

export function MyRequests() {
  const { user, ready } = useAuth();
  const cfg = useConfig();
  const toast = useToast();
  const [mode, setMode] = useState<"active" | "history" | "external">("active");
  const [rows, setRows] = useState<any[]>([]);
  const [counts, setCounts] = useState({ active: 0, history: 0 });
  const [prs, setPrs] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [pay, setPay] = useState<{ pr: any; method: string; code: string; file: File | null; busy: boolean } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [o, p] = await Promise.all([api.get("/v1/my-orders", { scope: mode === "history" ? "history" : "active" }), api.get("/v1/purchase-requests").catch(() => ({ data: [] }))]);
      setRows(o.data || []); setCounts(o.counts || { active: 0, history: 0 }); setPrs(p.data || []);
    } catch { setRows([]); } finally { setLoading(false); }
  }, [mode]);
  useEffect(() => { if (ready && user) load(); else if (ready) setLoading(false); }, [ready, user, load]);

  const externalOpen = prs.filter((p) => !p.order_id);
  const needAction = externalOpen.filter((p) => p.can_approve || p.can_pay).length;

  async function act(pr: any, kind: "approve" | "reject") {
    try { await api.post(`/v1/purchase-requests/${pr.id}/${kind}`, kind === "reject" ? { reason: "" } : undefined); toast(kind === "approve" ? "تمت الموافقة على العرض" : "تم رفض العرض", "info"); load(); } catch (e) { toast(errMsg(e), "err"); }
  }
  async function submitPay() {
    if (!pay) return;
    setPay({ ...pay, busy: true });
    try {
      await api.post(`/v1/purchase-requests/${pay.pr.id}/payment`, toForm({ method: pay.method, customer_notes: pay.code, receipt: pay.file }));
      toast(pay.method === "store_credit" ? "تم الدفع من رصيدك ✓" : "تم إرسال إثبات الدفع — بانتظار التأكيد"); setPay(null); load();
    } catch (e) { toast(errMsg(e), "err"); setPay((p) => p && { ...p, busy: false }); }
  }

  if (!ready || (loading && !rows.length && !prs.length)) return <PageLoader />;
  if (!user) return <div className="wrap py-10"><EmptyState icon="🔐" title="سجّلي دخولك لمتابعة طلباتك" action={<Link href="/login?redirect=/my-requests" className="btn btn-primary">تسجيل الدخول</Link>} /></div>;

  return (
    <div className="wrap max-w-3xl py-5 sm:py-8">
      <header className="mb-4"><h1 className="h-title">متابعة</h1><p className="text-sm text-muted">طلبات تسوق وصلة · طلباتي · على بابك · المتاجر العالمية</p></header>
      <Tabs className="mb-4" value={mode} onChange={setMode} items={[{ key: "active", label: "نشطة", count: counts.active || undefined }, { key: "history", label: "السابقة", count: counts.history || undefined }, { key: "external", label: "طلبات الشراء الخارجية", count: needAction || undefined }]} />

      {mode === "external" ? (
        !externalOpen.length ? <EmptyState icon="🌍" title="لا توجد طلبات شراء خارجية مستقلة" text="الصقي رابط منتج من شي إن أو أمازون أو نون وسنجهّز لكِ عرض سعر." action={<Link href="/buy-from-anywhere" className="btn btn-primary">لصق رابط منتج</Link>} /> :
          <ul className="space-y-3">{externalOpen.map((p) => (
            <li key={p.id} className="card card-pad space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2"><b className="flex items-center gap-2"><Globe size={17} className="text-brand" /> {p.platform?.name || "خارجي"} · #{p.id}</b><span className={cx("badge", PR_TONE[p.status] || "badge-mute")}>{p.status_label}</span></div>
              <ul className="space-y-1 text-sm">{p.items.map((i: any) => <li key={i.id} className="flex justify-between gap-2"><span>{i.product_name} × {i.quantity}</span>{i.final_price_syp && <b>{formatSyp(i.final_price_syp)}</b>}</li>)}</ul>
              {p.final_price_syp && <p className="flex justify-between border-t border-line pt-2 text-sm font-extrabold"><span>السعر النهائي</span><span className="text-brand-strong">{formatSyp(p.final_price_syp)}</span></p>}
              {p.latest_payment && <p className="text-xs font-bold text-muted">آخر دفعة: {p.latest_payment.method_label} · {p.latest_payment.status === "submitted" ? "بانتظار التأكيد" : p.latest_payment.status === "confirmed" ? "مؤكدة ✓" : "مرفوضة"}</p>}
              <div className="flex flex-wrap gap-2">
                {p.can_approve && <><button className="btn btn-primary btn-sm" onClick={() => act(p, "approve")}>موافقة على العرض</button><button className="btn btn-outline btn-sm" onClick={() => act(p, "reject")}>رفض</button></>}
                {p.can_pay && <button className="btn btn-primary btn-sm" onClick={() => setPay({ pr: p, method: Object.keys(p.payment_methods)[0], code: "", file: null, busy: false })}>ادفعي الآن</button>}
              </div>
            </li>))}</ul>
      ) : loading ? <PageLoader /> : !rows.length ? (
        <EmptyState icon={mode === "active" ? "🎉" : "📦"} title={mode === "active" ? "ما في طلبات نشطة هلّق" : "ما في طلبات سابقة"} action={mode === "active" ? <div className="flex flex-wrap justify-center gap-2"><Link href="/shop" className="btn btn-primary">تسوّقي الآن</Link><Link href="/express" className="btn btn-outline">اطلبي أكل</Link></div> : undefined} />
      ) : (
        <ul className="space-y-3">{rows.map((r) => {
          const express = r.type === "errand" || r.type === "express";
          const total = r.total == null ? null : express ? formatSyp(r.total) : cfg.money(r.total, "raw");
          return (
            <li key={r.key} className="card card-pad space-y-3 transition hover:shadow-pop">
              <div className="flex items-center justify-between gap-2">
                <span className={cx("inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-extrabold", express ? "bg-amber-100 text-amber-900" : "bg-brand-soft text-brand-strong")}>{express ? <Bike size={13} /> : <ShoppingBag size={13} />} {r.channel_label || r.source}</span>
                <span className={cx("badge", r.status_key === "delivered" ? "badge-ok" : ["cancelled", "failed_delivery", "returned"].includes(r.status_key) ? "badge-bad" : "badge-brand")}>{r.status_label}</span>
              </div>
              <div><div className="h-2 overflow-hidden rounded-full bg-brand-soft"><div className="h-full rounded-full bg-brand transition-all" style={{ width: `${r.progress_percent || 0}%` }} /></div>
                <p className="mt-1.5 text-xs font-bold text-muted">{r.eta_hint || (r.minutes_remaining ? `~${r.minutes_remaining} دقيقة` : r.status_label)}</p></div>
              {r.items?.length > 0 && <div className="flex items-center gap-2.5"><div className="flex -space-x-2 -space-x-reverse">{r.items.slice(0, 3).map((i: any, k: number) => <Img key={k} src={i.image} alt={i.name} className="size-11 rounded-xl border-2 border-white object-cover" fallback={(i.name || "؟")[0]} />)}</div><p className="line-clamp-1 text-sm font-bold">{r.items.map((i: any) => i.name).slice(0, 2).join(" · ")}</p></div>}
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
                <div className="text-xs text-muted"><b className="text-sm text-ink">#{express ? r.reference : r.id}</b> · {r.date_label}{total && <> · <b className="text-brand-strong">{total}</b></>}</div>
                <div className="flex gap-1.5">{r.invoice_url && r.can_invoice && <Link href={r.invoice_url} className="btn btn-outline btn-sm"><Receipt size={14} /> فاتورة</Link>}<Link href={r.track_url} className="btn btn-primary btn-sm">{r.type === "order" ? "تتبّع" : "التفاصيل"}</Link></div>
              </div>
            </li>);
        })}</ul>
      )}

      <Modal open={!!pay} onClose={() => setPay(null)} title={`دفع طلب شراء #${pay?.pr.id}`} size="sm"
        footer={<><button className="btn btn-ghost" onClick={() => setPay(null)}>إلغاء</button><button className="btn btn-primary" disabled={pay?.busy} onClick={submitPay}>{pay?.busy ? "…" : "تأكيد الدفع"}</button></>}>
        {pay && <div className="space-y-3">
          <p className="rounded-xl bg-brand-tint p-3 text-center text-lg font-extrabold text-brand-strong">{formatSyp(pay.pr.final_price_syp)}</p>
          <div className="grid gap-2">{Object.entries(pay.pr.payment_methods as Record<string, string>).map(([k, l]) => (
            <label key={k} className={cx("flex cursor-pointer items-center gap-3 rounded-xl border-2 p-3 text-sm font-extrabold", pay.method === k ? "border-brand bg-brand-tint" : "border-line")}><input type="radio" className="accent-[var(--brand)]" checked={pay.method === k} onChange={() => setPay({ ...pay, method: k })} />{l}{k === "store_credit" && <span className="text-xs font-bold text-muted">(رصيدك: {formatSyp(pay.pr.store_credit_syp)})</span>}</label>))}</div>
          {pay.pr.payment_instructions?.[pay.method] && <p className="text-xs text-muted">{String(pay.pr.payment_instructions[pay.method]).replace("{amount}", formatSyp(pay.pr.final_price_syp))}</p>}
          {pay.method !== "store_credit" && <><input className="input ltr text-start" placeholder="كود التحويل / العملية" value={pay.code} onChange={(e) => setPay({ ...pay, code: e.target.value })} />
            {!pay.pr.no_receipt_methods.includes(pay.method) && <input type="file" accept="image/*,application/pdf" className="input" onChange={(e) => setPay({ ...pay, file: e.target.files?.[0] || null })} />}</>}
        </div>}
      </Modal>
    </div>
  );
}
