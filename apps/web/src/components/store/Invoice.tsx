"use client";

import { WaslaLogo } from "@/components/Logo";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Printer } from "lucide-react";
import { api } from "@/lib/api";
import { dateAr, formatSyp } from "@/lib/format";
import { useAuth, useConfig } from "@/components/providers";
import { EmptyState, PageLoader } from "@/components/ui";

export function Invoice({ id }: { id: string }) {
  const { user, ready } = useAuth();
  const cfg = useConfig();
  const [inv, setInv] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => { if (ready && user) api.get(`/orders/${id}/invoice`).then(setInv).catch(() => {}).finally(() => setLoading(false)); else if (ready) setLoading(false); }, [ready, user, id]);
  if (!ready || loading) return <PageLoader />;
  if (!user || !inv) return <div className="wrap py-10"><EmptyState icon="🧾" title={user ? "ما لقينا الفاتورة" : "سجّلي دخولك لعرض الفاتورة"} action={<Link href={user ? "/my-requests" : `/login?redirect=/orders/${id}/invoice`} className="btn btn-primary">{user ? "طلباتي" : "دخول"}</Link>} /></div>;
  const rate = inv.totals.aed_to_syp || cfg.currency.aed_to_syp;
  const syp = (aed: number) => formatSyp(Math.round(aed * rate));
  return (
    <div className="wrap max-w-3xl py-6">
      <div className="no-print mb-4 flex justify-between"><Link href={`/orders/${id}/track`} className="btn btn-outline btn-sm">← تتبع الطلب</Link><button className="btn btn-primary btn-sm" onClick={() => window.print()}><Printer size={15} /> طباعة / حفظ PDF</button></div>
      <article className="card !rounded-2xl p-6 sm:p-9" id="invoice">
        <header className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-brand pb-5">
          <div><WaslaLogo className="text-brand" markClass="h-11" textClass="text-3xl" /><p className="mt-2 text-xs text-muted">وصلة — سوق إلكتروني سوري</p></div>
          <div className="text-end"><h1 className="text-2xl font-extrabold text-brand-strong">فاتورة</h1><p className="ltr font-bold">{inv.invoice_number}</p><p className="text-xs text-muted">تاريخ الطلب: {dateAr(inv.placed_at, true)}</p><span className="badge badge-brand mt-1">{inv.status_label}</span></div>
        </header>
        <section className="grid gap-5 py-5 text-sm sm:grid-cols-2">
          <div><h2 className="mb-1.5 text-xs font-extrabold text-muted">العميل</h2><p className="font-extrabold">{inv.customer.name}</p><p className="ltr text-start text-muted">{inv.customer.email}</p>{inv.customer.phone && <p className="ltr text-start text-muted">{inv.customer.phone}</p>}</div>
          {inv.shipping_address && <div><h2 className="mb-1.5 text-xs font-extrabold text-muted">عنوان التوصيل</h2><p className="font-extrabold">{inv.shipping_address.recipient_name}</p><p className="text-muted">{inv.shipping_address.street_address}، {[inv.shipping_address.state, inv.shipping_address.city].filter(Boolean).join(" — ")}</p><p className="ltr text-start text-muted">{inv.shipping_address.phone}</p></div>}
        </section>
        <div className="overflow-x-auto rounded-xl border border-line"><table className="tbl"><thead><tr><th>#</th><th>المنتج</th><th>المصدر</th><th>الكمية</th><th>سعر الوحدة</th><th>الإجمالي</th></tr></thead>
          <tbody>{inv.items.map((i: any, k: number) => <tr key={k}><td>{k + 1}</td><td className="font-bold">{i.name}</td><td>{i.source}</td><td>{i.quantity}</td><td>{syp(i.unit_price)}</td><td className="font-extrabold">{syp(i.line_total)}</td></tr>)}</tbody></table></div>
        <section className="ms-auto mt-5 w-full max-w-xs space-y-1.5 text-sm">
          <div className="flex justify-between"><span className="text-muted">المجموع الفرعي</span><b>{syp(inv.totals.subtotal)}</b></div>
          <div className="flex justify-between"><span className="text-muted">الشحن والتغليف</span><b>{syp(inv.totals.shipping_cost)}</b></div>
          {inv.totals.discount_amount > 0 && <div className="flex justify-between text-success"><span>خصم {inv.coupon_code && `(${inv.coupon_code})`}</span><b>−{syp(inv.totals.discount_amount)}</b></div>}
          {inv.totals.wallet_amount > 0 && <div className="flex justify-between text-success"><span>من المحفظة</span><b>−{syp(inv.totals.wallet_amount)}</b></div>}
          <div className="flex justify-between border-t-2 border-brand pt-2 text-lg font-extrabold"><span>الإجمالي</span><span className="text-brand-strong">{formatSyp(inv.totals.total_syp)}</span></div>
        </section>
        <footer className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4 text-xs text-muted">
          {inv.payment && <span>الدفع: <b className="text-ink">{inv.payment.method_label}</b> · {inv.payment.status === "paid" ? "مدفوع ✓" : "بانتظار التأكيد"}</span>}
          {inv.is_gift && <span>🎁 هدية{inv.gift_message ? `: «${inv.gift_message}»` : ""}</span>}
          <span>شكراً لتسوقكم مع وصلة 💚</span>
        </footer>
      </article>
    </div>
  );
}
