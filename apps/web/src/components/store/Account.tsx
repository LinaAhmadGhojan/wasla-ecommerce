"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, MapPin, Pencil, Plus, Star, Trash2 } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { cx, formatSyp } from "@/lib/format";
import { useAuth, useConfig, useToast } from "@/components/providers";
import { EmptyState, Img, PageLoader, Stepper } from "@/components/ui";
import { AddressData, AddressForm } from "./AddressForm";

/* ───────────────────────────── order confirmation ───────────────────────────── */
export function OrderConfirmation() {
  const sp = useSearchParams();
  const cfg = useConfig();
  const { ready, user } = useAuth();
  const [orders, setOrders] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    if (!ready) return;
    const ids = (sp.get("orders") || "").split(",").filter(Boolean);
    if (!ids.length || !user) { setLoading(false); return; }
    Promise.all(ids.map((id) => api.get(`/orders/${id}`))).then(setOrders).catch(() => setOrders([])).finally(() => setLoading(false));
  }, [ready, user, sp]);
  if (loading) return <PageLoader />;
  if (!orders.length) return <div className="wrap py-10"><EmptyState icon="🔎" title="ما لقينا هالطلب" action={<Link href="/shop" className="btn btn-primary">العودة للمتجر</Link>} /></div>;
  return (
    <div className="wrap max-w-3xl space-y-5 py-8">
      <div className="card relative overflow-hidden !rounded-3xl bg-gradient-to-br from-brand to-brand-deep p-8 text-center text-white">
        <span className="absolute -start-10 -top-10 size-40 rounded-full bg-white/10" />
        <div className="relative">
          <Img src="/brand/illustrations/success-check.png" alt="" className="mx-auto size-24 object-contain drop-shadow-xl" fallback="✅" />
          <h1 className="mt-2 text-2xl font-extrabold sm:text-3xl">تم استلام طلبك!</h1>
          <p className="mt-1.5 text-white/85">وصلتنا… وطلبك صار جاهز للتجهيز. بنخبّرك بكل خطوة.</p>
        </div>
      </div>
      {orders.map((o) => {
        const awaiting = o.payment?.status === "pending" && cfg.payments.rules[o.payment.payment_method]?.admin_confirm;
        return (
          <section key={o.id} className="card card-pad space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-lg font-extrabold">طلب #{o.id}</h2><span className="badge badge-brand">{o.status_label}</span></div>
            <ul className="divide-y divide-line/70 text-sm">{o.items.map((i: any) => <li key={i.id} className="flex items-center gap-3 py-2"><Img src={i.image} alt="" className="size-12 rounded-xl object-cover" /><span className="flex-1">{i.name} <small className="text-muted">× {i.quantity}</small></span><b>{formatSyp(cfg.syp(i.line_total, i.source_type === "external" ? "raw" : "product"))}</b></li>)}</ul>
            <div className="flex justify-between border-t border-line pt-3 font-extrabold"><span>الإجمالي</span><span className="text-brand-strong">{formatSyp(Math.round(o.total * cfg.currency.aed_to_syp))}</span></div>
            {o.payment && <p className="flex items-center gap-2 rounded-xl bg-brand-tint px-3.5 py-2.5 text-sm font-bold"><CheckCircle2 size={17} className={o.payment.status === "paid" ? "text-success" : "text-warn"} /> الدفع: {o.payment.method_label} · {o.payment.status === "paid" ? "مؤكَّد ✓" : awaiting ? "بانتظار تأكيد وصلة للإثبات" : "قيد الانتظار"}</p>}
            <Link href={`/orders/${o.id}/track`} className="btn btn-primary btn-block">تتبّع الطلب #{o.id}</Link>
          </section>
        );
      })}
      <div className="text-center"><Link href="/shop" className="btn btn-outline">تسوّقي المزيد</Link></div>
    </div>
  );
}

/* ───────────────────────────── addresses ───────────────────────────── */
export function AddressesView() {
  const { user, ready } = useAuth();
  const toast = useToast();
  const [rows, setRows] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [edit, setEdit] = useState<Partial<AddressData> | null>(null);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");
  const load = useCallback(() => api.get("/addresses").then(setRows).catch(() => {}).finally(() => setLoading(false)), []);
  useEffect(() => { if (ready && user) load(); else if (ready) setLoading(false); }, [ready, user, load]);

  async function save(a: AddressData) {
    setSaving(true); setErr("");
    try {
      const { id, ...body } = a as any;
      for (const k of ["label_type_ar", "has_coordinates", "created_at", "updated_at", "user_id"]) delete (body as any)[k];
      if (id) await api.put(`/addresses/${id}`, body); else await api.post("/addresses", body);
      toast("تم حفظ العنوان"); setEdit(null); load();
    } catch (e) { setErr(e instanceof ApiError ? e.flat : "تعذّر الحفظ."); } finally { setSaving(false); }
  }
  if (!ready || loading) return <PageLoader />;
  if (!user) return <div className="wrap py-10"><EmptyState icon="🔐" title="سجّلي دخولك لإدارة عناوينك" action={<Link href="/login?redirect=/addresses" className="btn btn-primary">دخول</Link>} /></div>;
  return (
    <div className="wrap max-w-4xl py-6">
      <div className="mb-4 flex items-center justify-between gap-3"><h1 className="h-title flex items-center gap-2"><MapPin className="text-brand" /> عناويني</h1>{!edit && <button className="btn btn-primary" onClick={() => setEdit({ is_default: rows.length === 0, recipient_name: user.name, phone: user.phone || "" })}><Plus size={16} /> عنوان جديد</button>}</div>
      {edit ? <section className="card card-pad"><AddressForm initial={edit} saving={saving} error={err} title={edit.id ? "تعديل العنوان" : "عنوان جديد"} onSubmit={save} onCancel={() => setEdit(null)} /></section>
        : rows.length === 0 ? <EmptyState icon="📍" title="ما في عناوين محفوظة" text="أضيفي عنوانك مرة واحدة وتسرّعي الدفع بعدها." action={<button className="btn btn-primary" onClick={() => setEdit({ is_default: true, recipient_name: user.name, phone: user.phone || "" })}>إضافة عنوان</button>} />
          : <div className="grid gap-3 sm:grid-cols-2">{rows.map((a) => (
            <article key={a.id} className={cx("card card-pad", a.is_default && "ring-2 ring-brand")}>
              <div className="flex items-start justify-between gap-2"><h3 className="flex items-center gap-1.5 font-extrabold"><MapPin size={16} className="text-brand" /> {a.label || a.label_type_ar}</h3>{a.is_default && <span className="badge badge-brand">افتراضي</span>}</div>
              <p className="mt-2 text-sm">{a.recipient_name} · <span className="ltr">{a.phone}</span></p>
              <p className="text-sm text-muted">{a.street_address}، {[a.state, a.city].filter(Boolean).join(" — ")}</p>
              {a.courier_notes && <p className="mt-1 text-xs text-muted">ملاحظة: {a.courier_notes}</p>}
              {!a.has_coordinates && <p className="mt-1 text-xs font-bold text-warn">⚠ حدّدي الموقع على الخريطة</p>}
              <div className="mt-3 flex flex-wrap gap-1.5">
                {!a.is_default && <button className="btn btn-soft btn-sm" onClick={async () => { await api.post(`/addresses/${a.id}/default`); load(); }}><Star size={13} /> افتراضي</button>}
                <button className="btn btn-outline btn-sm" onClick={() => setEdit(a)}><Pencil size={13} /> تعديل</button>
                <button className="btn btn-ghost btn-sm !text-danger" onClick={async () => { if (confirm("حذف هذا العنوان؟")) { await api.delete(`/addresses/${a.id}`); toast("تم الحذف", "info"); load(); } }}><Trash2 size={13} /> حذف</button>
              </div></article>))}</div>}
    </div>
  );
}
