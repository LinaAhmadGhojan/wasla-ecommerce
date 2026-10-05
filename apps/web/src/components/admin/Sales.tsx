"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { api, errMsg, toForm } from "@/lib/api";
import { cx } from "@/lib/format";
import { useToast } from "@/components/providers";
import { Field, Img, Modal, PageLoader, Stepper, Tabs } from "@/components/ui";
import { Col, Confirm, DataTable, PageHead, Pager, SearchBox, Status, dt, money, num, useAction, useAdminList } from "./kit";

/* ───────────────────────────── dashboard ───────────────────────────── */
export function Dashboard() {
  const [d, setD] = useState<any>(null);
  useEffect(() => { api.get("/admin/dashboard").then(setD).catch(() => {}); }, []);
  if (!d) return <PageLoader />;
  const max = Math.max(1, ...d.orders_by_day.map((x: any) => x.count));
  const stat = (label: string, v: any, href: string, tone = "") => <Link href={href} className={cx("card card-pad transition hover:shadow-pop", tone)}><p className="text-xs font-bold text-muted">{label}</p><p className="mt-1 text-2xl font-extrabold">{v}</p></Link>;
  return (
    <div className="space-y-5">
      <PageHead title="لوحة التحكم" sub={`سعر الصرف: 1 د.إ = ${num(d.exchange_rate)} ل.س`} />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {stat("الإيرادات المؤكدة", money(d.revenue_syp), "/admin/orders", "!bg-brand-tint")}{stat("الطلبات", d.counts.orders, "/admin/orders")}{stat("بانتظار التأكيد", d.counts.pending_orders, "/admin/orders/local?status=pending")}{stat("إرجاع معلّق", d.counts.pending_returns, "/admin/returns")}
        {stat("المنتجات", d.counts.products, "/admin/products")}{stat("المستخدمون", d.counts.users, "/admin/users")}{stat("طلبات شراء جديدة", d.pr_new, "/admin/purchase-requests")}{stat("بانتظار دفع الزبون", d.pr_awaiting_payment, "/admin/purchase-requests")}
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <section className="card card-pad lg:col-span-2"><h2 className="mb-3 font-extrabold">الطلبات آخر 14 يوم</h2>
          <div className="flex h-36 items-end gap-1.5">{d.orders_by_day.map((x: any) => <div key={x.day} className="group flex h-full flex-1 flex-col items-center justify-end gap-1" title={`${x.day}: ${x.count}`}><span className="text-[10px] font-bold text-muted opacity-0 group-hover:opacity-100">{x.count}</span><div className="w-full rounded-t-md bg-brand/80 transition group-hover:bg-brand" style={{ height: `${Math.max(4, (x.count / max) * 100)}%` }} /><span className="text-[9px] text-muted">{x.day.slice(8)}</span></div>)}</div></section>
        <section className="card card-pad"><h2 className="mb-3 font-extrabold">حسب الحالة</h2><ul className="space-y-2 text-sm">{d.orders_by_status.length ? d.orders_by_status.map((s: any) => <li key={s.status} className="flex items-center justify-between"><Status k={s.status} label={s.label} /><b>{s.count}</b></li>) : <li className="text-muted">لا طلبات</li>}</ul></section>
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <section className="card overflow-hidden lg:col-span-2"><h2 className="p-4 pb-2 font-extrabold">آخر الطلبات</h2>
          <table className="tbl"><tbody>{d.recent_orders.map((o: any) => <tr key={o.id}><td><Link href={`/admin/orders/${o.id}`} className="font-extrabold text-brand">#{o.id}</Link></td><td>{o.customer}</td><td><Status k={o.status} label={o.status_label} /></td><td className="font-bold">{money(o.total_syp)}</td></tr>)}</tbody></table></section>
        <section className="space-y-4"><div className="card card-pad"><h2 className="mb-2 font-extrabold">مخزون منخفض</h2><ul className="space-y-1.5 text-sm">{d.low_stock.length ? d.low_stock.map((p: any) => <li key={p.id} className="flex justify-between gap-2"><Link href={`/admin/products/${p.id}`} className="line-clamp-1 hover:text-brand">{p.name}</Link><b className="text-danger">{p.stock}</b></li>) : <li className="text-muted">كل شي تمام ✓</li>}</ul></div>
          <div className="card card-pad"><h2 className="mb-2 font-extrabold">الأكثر مبيعاً</h2><ul className="space-y-1.5 text-sm">{d.top_products.map((p: any, i: number) => <li key={i} className="flex justify-between gap-2"><span className="line-clamp-1">{p.name}</span><b>{p.qty}</b></li>)}</ul></div></section>
      </div>
    </div>
  );
}

/* ───────────────────────────── orders list ───────────────────────────── */
export function OrdersList({ local = false }: { local?: boolean }) {
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [source, setSource] = useState("");
  const [page, setPage] = useState(1);
  const { rows, meta, extra, loading } = useAdminList(local ? "/orders/local" : "/orders", { q: q || undefined, status: status || undefined, source: source || undefined, page });
  const statuses: Record<string, string> = { ...(extra.statuses || {}), ...(!local ? extra.pr_statuses || {} : {}) };
  const cols: Col[] = local ? [
    { key: "id", label: "#", render: (r) => <b>#{r.id}</b> }, { key: "customer", label: "الزبون" }, { key: "total", label: "الإجمالي", render: (r) => <b>{money(r.total_syp)}</b> },
    { key: "payment", label: "الدفع", render: (r) => <span className="text-xs">{r.payment_label}<br /><Status k={r.payment_status} label={r.payment_status} /></span> },
    { key: "status", label: "الحالة", render: (r) => <Status k={r.status} label={r.status_label} /> }, { key: "driver", label: "المندوب", render: (r) => r.driver || "—" }, { key: "placed_at", label: "التاريخ", render: (r) => dt(r.placed_at) },
  ] : [
    { key: "id", label: "#", render: (r) => <b>{r.type === "external" ? "PR-" : "#"}{r.id}</b> }, { key: "source", label: "المصدر" }, { key: "customer_name", label: "الزبون", render: (r) => <span>{r.customer_name}<br /><small className="text-muted">{r.customer_phone}</small></span> },
    { key: "amount_label", label: "المبلغ", render: (r) => <b>{r.amount_label}</b> }, { key: "payment_status", label: "الدفع", render: (r) => r.payment_status ? <Status k={r.payment_status} label={r.payment_status} /> : "—" },
    { key: "status", label: "الحالة", render: (r) => <Status k={r.status} label={r.status_label} /> }, { key: "created_at", label: "التاريخ" },
  ];
  return (
    <div>
      <PageHead title={local ? "طلبات المتجر" : "كل الطلبات"} sub={local ? "الطلبات المحلية — تجهيز، توصيل، دفع" : "محلي + شراء خارجي في قائمة واحدة"} />
      <div className="mb-3 flex flex-wrap gap-2"><SearchBox value={q} onChange={(v) => { setQ(v); setPage(1); }} placeholder="رقم / اسم / هاتف" />
        <select className="input !min-h-10 !w-auto" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}><option value="">كل الحالات</option>{Object.entries(statuses).map(([k, l]) => <option key={k} value={k}>{l as string}</option>)}</select>
        {!local && extra.platforms && <select className="input !min-h-10 !w-auto" value={source} onChange={(e) => { setSource(e.target.value); setPage(1); }}><option value="">كل المصادر</option><option value="local">وصلة (محلي)</option>{extra.platforms.map((p: any) => <option key={p.slug} value={p.slug}>{p.name}</option>)}</select>}</div>
      <DataTable cols={cols} rows={rows} loading={loading} rowKey={(r, i) => r.key ?? r.id ?? i} onRow={(r) => { window.location.href = r.admin_url || `/admin/orders/${r.id}`; }} />
      <Pager meta={meta} onChange={setPage} />
    </div>
  );
}

/* ───────────────────────────── order detail ───────────────────────────── */
export function OrderDetail({ id }: { id: string }) {
  const toast = useToast();
  const [o, setO] = useState<any>(null);
  const [drivers, setDrivers] = useState<any[]>([]);
  const [driver, setDriver] = useState("");
  const [note, setNote] = useState("");
  const [otp, setOtp] = useState("");
  const [fail, setFail] = useState<{ reason: string; note: string } | null>(null);
  const [proof, setProof] = useState<File | null>(null);
  const [sig, setSig] = useState<File | null>(null);
  const load = () => api.get(`/admin/orders/${id}`).then(setO).catch((e) => toast(errMsg(e), "err"));
  useEffect(() => { load(); api.get("/admin/drivers").then((d) => setDrivers(d.data)).catch(() => {}); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  const { run, busy } = useAction();
  const post = (key: string, path: string, body?: any, ok?: string) => run(key, async () => { const r = await api.post(`/admin/orders/${id}${path}`, body); if (r.order) setO(r.order); return r; }, ok);
  if (!o) return <PageLoader />;
  const pay = o.payment_detail;
  return (
    <div className="space-y-4">
      <PageHead title={`طلب #${o.id}`} sub={`${o.sources} · ${dt(o.placed_at)}`} actions={<><Status k={o.status} label={o.status_label} /><Link className="btn btn-outline btn-sm" href={`/orders/${o.id}/invoice`} target="_blank">فاتورة</Link></>} />
      <section className="card card-pad"><Stepper steps={o.customer_status_steps.map((s: any) => ({ ...s }))} /></section>
      <div className="grid items-start gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <section className="card card-pad"><h2 className="mb-2 font-extrabold">البنود</h2>
            <ul className="divide-y divide-line/70 text-sm">{o.items.map((i: any) => <li key={i.id} className="flex items-center gap-3 py-2"><Img src={i.image} alt="" className="size-12 rounded-xl object-cover" /><span className="flex-1">{i.name} × {i.quantity}<small className="block text-muted">{i.source}</small></span><b>{i.line_total} د.إ</b></li>)}</ul>
            <div className="mt-2 space-y-1 border-t border-line pt-2 text-sm"><p className="flex justify-between"><span className="text-muted">المجموع</span>{o.subtotal} د.إ</p><p className="flex justify-between"><span className="text-muted">الشحن</span>{o.shipping_cost} د.إ</p>{o.discount_amount > 0 && <p className="flex justify-between text-success"><span>خصم</span>−{o.discount_amount} د.إ</p>}<p className="flex justify-between text-lg font-extrabold"><span>الإجمالي</span><span>{o.total} د.إ <small className="text-muted">≈ {money(o.total_syp)}</small></span></p></div></section>
          <section className="card card-pad space-y-3"><h2 className="font-extrabold">إجراءات التوصيل</h2>
            <div className="flex flex-wrap items-end gap-2"><Field label="تغيير الحالة" className="min-w-40"><select className="input" id="ns" defaultValue=""><option value="" disabled>اختاري…</option>{o.next_statuses.map((s: string) => <option key={s} value={s}>{o.statuses[s]}</option>)}</select></Field>
              <input className="input !w-48" placeholder="ملاحظة (اختياري)" value={note} onChange={(e) => setNote(e.target.value)} />
              <button className="btn btn-primary" disabled={busy === "st"} onClick={() => { const v = (document.getElementById("ns") as HTMLSelectElement).value; if (!v) return toast("اختاري حالة", "err"); if (v === "failed_delivery") return setFail({ reason: "customer_absent", note }); run("st", async () => { const r = await api.patch(`/admin/orders/${id}/status`, { status: v, note }); setO(r.order); return r; }); }}>تحديث</button></div>
            <div className="flex flex-wrap items-end gap-2"><Field label="المندوب" className="min-w-40"><select className="input" value={driver} onChange={(e) => setDriver(e.target.value)}><option value="">اختاري…</option>{drivers.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></Field><button className="btn btn-soft" disabled={!driver || busy === "dr"} onClick={() => post("dr", "/assign-driver", { driver_id: Number(driver) })}>إسناد</button>{o.driver && <span className="text-sm font-bold">الحالي: {o.driver.name}</span>}</div>
            <div><p className="label">مراحل لوجستية (ظاهرة للزبون)</p><div className="flex flex-wrap gap-1.5">{o.logistics_checklist.map((l: any) => <button key={l.key} disabled={l.done} className={cx("chip", l.done && "chip-on")} onClick={() => post("lg", "/logistics", { logistics: l.key })}>{l.done ? "✓ " : ""}{l.label}</button>)}</div></div>
            {["shipped", "out_for_delivery", "failed_delivery"].includes(o.status) && <div className="space-y-2 rounded-2xl bg-brand-tint p-3"><p className="text-sm font-extrabold">التسليم برمز الاستلام {o.delivery_otp && <span className="ltr rounded-lg bg-white px-2 py-0.5 tracking-widest">{o.delivery_otp}</span>}</p>
              <div className="flex flex-wrap gap-2"><input className="input ltr !w-36 text-center tracking-widest" maxLength={6} placeholder="000000" value={otp} onChange={(e) => setOtp(e.target.value)} /><button className="btn btn-soft btn-sm" onClick={() => post("vo", "/verify-otp", { otp })}>تحقق</button><button className="btn btn-outline btn-sm" onClick={() => post("ro", "/regenerate-otp")}>رمز جديد</button></div>
              <div className="grid gap-2 sm:grid-cols-2"><Field label="صورة إثبات"><input type="file" accept="image/*" className="input" onChange={(e) => setProof(e.target.files?.[0] || null)} /></Field><Field label="توقيع"><input type="file" accept="image/*" className="input" onChange={(e) => setSig(e.target.files?.[0] || null)} /></Field></div>
              <div className="flex gap-2"><button className="btn btn-primary" disabled={busy === "dl"} onClick={() => run("dl", async () => { const r = await api.post(`/admin/orders/${id}/deliver`, toForm({ otp, proof_photo: proof, signature: sig })); setO(r.order); return r; })}>تسليم الطلب</button><button className="btn btn-outline !text-danger" onClick={() => setFail({ reason: "customer_absent", note: "" })}>تعذّر التسليم</button></div></div>}
            {o.failure_label && <p className="rounded-xl bg-red-50 p-3 text-sm font-bold text-danger">تعذّر التسليم: {o.failure_label}</p>}
          </section>
          <section className="card card-pad"><h2 className="mb-3 font-extrabold">سجل الأحداث</h2><ol className="space-y-3 border-s-2 border-line ps-4">{[...o.events].reverse().map((e: any) => <li key={e.id} className="relative"><span className="absolute -start-[1.4rem] top-1.5 size-2.5 rounded-full bg-brand" /><b className="text-sm">{e.title}</b>{e.meta?.customer_visible === false && <span className="badge badge-mute ms-2">داخلي</span>}<p className="text-xs text-muted">{dt(e.created_at)} · {e.actor || "النظام"}{e.note ? ` — ${e.note}` : ""}</p></li>)}</ol></section>
        </div>
        <div className="space-y-4">
          <section className="card card-pad space-y-1 text-sm"><h2 className="mb-1 font-extrabold">الزبون</h2><p className="font-bold">{o.customer?.name}</p><p className="ltr text-start text-muted">{o.customer?.phone}</p><p className="text-muted">{o.customer?.email}</p>
            {o.shipping_address && <p className="mt-2 border-t border-line pt-2">📍 {o.shipping_address.street_address}، {o.shipping_address.city}{o.shipping_address.latitude && <a className="ms-2 font-bold text-brand" target="_blank" rel="noreferrer" href={`https://www.google.com/maps?q=${o.shipping_address.latitude},${o.shipping_address.longitude}`}>خريطة</a>}</p>}
            {o.customer_notes && <p className="rounded-lg bg-amber-50 p-2 text-xs">📝 {o.customer_notes}</p>}
            {o.gift?.is_gift && <p className="rounded-lg bg-pink-50 p-2 text-xs">🎁 هدية إلى {o.gift.recipient_name} {o.gift.message && `— «${o.gift.message}»`}</p>}</section>
          {pay && <section className="card card-pad space-y-2 text-sm"><h2 className="font-extrabold">الدفع</h2><p className="flex items-center justify-between"><span>{pay.method_label}</span><Status k={pay.status === "paid" ? "paid" : pay.status} label={pay.status} /></p>{pay.transfer_code && <p>الكود: <b className="ltr">{pay.transfer_code}</b></p>}{pay.receipt_url && <a href={pay.receipt_url} target="_blank" rel="noreferrer"><Img src={pay.receipt_url} alt="وصل" className="max-h-56 w-full rounded-xl object-contain ring-1 ring-line" /></a>}
            {pay.status !== "paid" && <div className="flex gap-2"><button className="btn btn-primary btn-sm flex-1" onClick={() => post("cp", "/confirm-payment")}>تأكيد الدفع</button><button className="btn btn-outline btn-sm !text-danger" onClick={() => post("rp", "/reject-payment", { note: "الإثبات غير صالح" })}>رفض</button></div>}</section>}
          {o.purchase_requests?.length > 0 && <section className="card card-pad text-sm"><h2 className="mb-1 font-extrabold">طلبات الشراء الخارجي</h2>{o.purchase_requests.map((p: any) => <Link key={p.id} href={`/admin/purchase-requests/${p.id}`} className="flex justify-between py-1 hover:text-brand"><span>PR-{p.id} · {p.platform}</span><Status k={p.status} label={p.status_label} /></Link>)}</section>}
          {(o.proof_photo_url || o.signature_url) && <section className="card card-pad"><h2 className="mb-2 font-extrabold">إثبات التسليم</h2><div className="flex gap-2">{o.proof_photo_url && <Img src={o.proof_photo_url} alt="" className="size-24 rounded-xl object-cover" />}{o.signature_url && <Img src={o.signature_url} alt="" className="size-24 rounded-xl bg-white object-contain ring-1 ring-line" />}</div></section>}
        </div>
      </div>
      <Modal open={!!fail} onClose={() => setFail(null)} title="تعذّر التسليم" size="sm" footer={<><button className="btn btn-ghost" onClick={() => setFail(null)}>إلغاء</button><button className="btn btn-primary" onClick={async () => { if (await run("fl", async () => { const r = await api.post(`/admin/orders/${id}/fail-delivery`, { failure_reason: fail!.reason, note: fail!.note }); setO(r.order); return r; })) setFail(null); }}>تسجيل</button></>}>
        {fail && <div className="space-y-3"><Field label="السبب"><select className="input" value={fail.reason} onChange={(e) => setFail({ ...fail, reason: e.target.value })}>{Object.entries(o.failure_reasons).map(([k, l]) => <option key={k} value={k}>{l as string}</option>)}</select></Field><Field label="ملاحظة"><input className="input" value={fail.note} onChange={(e) => setFail({ ...fail, note: e.target.value })} /></Field></div>}
      </Modal>
    </div>
  );
}

/* ───────────────────────────── purchase requests ───────────────────────────── */
export function PurchaseRequests() {
  const [status, setStatus] = useState("");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const { rows, meta, extra, loading } = useAdminList("/purchase-requests", { status: status || undefined, q: q || undefined, page });
  const cols: Col[] = [
    { key: "id", label: "#", render: (r) => <b>PR-{r.id}</b> }, { key: "customer", label: "الزبون", render: (r) => r.customer?.name }, { key: "platform", label: "المنصة" },
    { key: "items_count", label: "البنود" }, { key: "final_price_syp", label: "العرض", render: (r) => r.final_price_syp ? money(r.final_price_syp) : <span className="text-muted">لم يُسعَّر</span> },
    { key: "status", label: "الحالة", render: (r) => <Status k={r.status} label={r.status_label} /> }, { key: "latest_payment_status", label: "الدفعة", render: (r) => r.latest_payment_status ? <Status k={r.latest_payment_status} label={r.latest_payment_status} /> : "—" },
    { key: "batch", label: "الدفعة", render: (r) => r.batch || "—" }, { key: "created_at", label: "التاريخ", render: (r) => dt(r.created_at) },
  ];
  return (<div><PageHead title="طلبات الشراء الخارجي" sub="SHEIN وغيره — عرض سعر ← موافقة ← دفع ← شراء" />
    <div className="mb-3 flex flex-wrap gap-2"><SearchBox value={q} onChange={(v) => { setQ(v); setPage(1); }} /><select className="input !min-h-10 !w-auto" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}><option value="">كل الحالات</option>{Object.entries(extra.statuses || {}).map(([k, l]) => <option key={k} value={k}>{l as string}</option>)}</select></div>
    <DataTable cols={cols} rows={rows} loading={loading} onRow={(r) => { window.location.href = `/admin/purchase-requests/${r.id}`; }} /><Pager meta={meta} onChange={setPage} /></div>);
}

export function PurchaseRequestDetail({ id }: { id: string }) {
  const toast = useToast();
  const [p, setP] = useState<any>(null);
  const [form, setForm] = useState<any>(null);
  const [rej, setRej] = useState(false);
  const apply = (r: any) => { setP(r); setForm({ admin_notes: r.admin_notes || "", estimated_price: r.estimated_price ?? "", final_price: r.final_price ?? "", items: r.items.map((i: any) => ({ id: i.id, source_price: i.source_price ?? "", service_fee: i.service_fee ?? "", shipping_fee: i.shipping_fee ?? "", final_price: i.final_price ?? "" })) }); };
  useEffect(() => { api.get(`/admin/purchase-requests/${id}`).then(apply).catch((e) => toast(errMsg(e), "err")); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  const { run, busy } = useAction();
  if (!p || !form) return <PageLoader />;
  const setItem = (idx: number, k: string, v: string) => setForm({ ...form, items: form.items.map((x: any, i: number) => i === idx ? { ...x, [k]: v } : x) });
  const lastPay = p.payments[p.payments.length - 1];
  return (
    <div className="space-y-4">
      <PageHead title={`طلب شراء PR-${p.id}`} sub={`${p.platform} · ${p.customer?.name} · ${p.customer?.phone || ""}`} actions={<Status k={p.status} label={p.status_label} />} />
      <div className="grid items-start gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <section className="card card-pad space-y-3"><h2 className="font-extrabold">البنود وعرض السعر (د.إ)</h2>
            {p.url && <a href={p.url} target="_blank" rel="noreferrer" className="ltr line-clamp-1 block text-xs font-bold text-brand">{p.url}</a>}
            {p.items.map((i: any, idx: number) => <div key={i.id} className="rounded-2xl bg-brand-tint p-3"><p className="text-sm font-extrabold">{i.product_name} × {i.quantity}</p>{i.variant_data?.color_name && <p className="text-xs text-muted">{i.variant_data.color_name} {i.variant_data.size_name}</p>}
              <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">{[["source_price", "سعر المصدر"], ["service_fee", "رسوم الخدمة"], ["shipping_fee", "الشحن"], ["final_price", "النهائي"]].map(([k, l]) => <Field key={k} label={l}><input className="input ltr text-start" type="number" step="any" value={form.items[idx][k]} onChange={(e) => setItem(idx, k, e.target.value)} /></Field>)}</div></div>)}
            <div className="grid gap-2 sm:grid-cols-2"><Field label="السعر التقديري (د.إ)"><input className="input ltr text-start" type="number" step="any" value={form.estimated_price} onChange={(e) => setForm({ ...form, estimated_price: e.target.value })} /></Field><Field label="السعر النهائي للطلب (د.إ)" hint={`سعر الصرف الحالي ${num(p.current_rate)}`}><input className="input ltr text-start" type="number" step="any" value={form.final_price} onChange={(e) => setForm({ ...form, final_price: e.target.value })} /></Field></div>
            <Field label="ملاحظات الإدارة"><textarea className="input" rows={2} value={form.admin_notes} onChange={(e) => setForm({ ...form, admin_notes: e.target.value })} /></Field>
            {p.customer_notes && <p className="rounded-xl bg-amber-50 p-2 text-sm">ملاحظة الزبون: {p.customer_notes}</p>}
            <button className="btn btn-primary" disabled={busy === "q"} onClick={() => run("q", async () => { const r = await api.put(`/admin/purchase-requests/${id}/quote`, form); apply(r); return r; })}>حفظ وإرسال عرض السعر</button></section>
          <section className="card card-pad"><h2 className="mb-2 font-extrabold">الدفعات</h2>{!p.payments.length ? <p className="text-sm text-muted">لا دفعات بعد.</p> : <ul className="space-y-3">{p.payments.map((x: any) => <li key={x.id} className="flex flex-wrap items-center gap-3 rounded-2xl bg-brand-tint p-3 text-sm">{x.receipt_url && <a href={x.receipt_url} target="_blank" rel="noreferrer"><Img src={x.receipt_url} alt="" className="size-16 rounded-lg object-cover" /></a>}<div className="flex-1"><b>{x.method_label} — {money(x.amount_syp)}</b><p className="text-xs text-muted">{x.customer_notes && <>كود: <span className="ltr">{x.customer_notes}</span> · </>}{dt(x.submitted_at)}</p></div><Status k={x.status} label={x.status} /></li>)}</ul>}
            {lastPay?.status === "submitted" && <div className="mt-3 flex gap-2"><button className="btn btn-primary" onClick={() => run("cp", async () => { const r = await api.post(`/admin/purchase-requests/${id}/confirm-payment`); apply(r); return r; })}>تأكيد الدفع</button><button className="btn btn-outline !text-danger" onClick={() => run("rp", async () => { const r = await api.post(`/admin/purchase-requests/${id}/reject-payment`); apply(r); return r; })}>رفض</button></div>}</section>
        </div>
        <section className="card card-pad space-y-3"><h2 className="font-extrabold">سير الحالة</h2>
          <ol className="space-y-1 text-sm">{Object.entries(p.statuses).filter(([k]) => !["cancelled", "rejected"].includes(k)).map(([k, l]) => <li key={k} className={cx("rounded-lg px-3 py-1.5", k === p.status ? "bg-brand font-extrabold text-white" : "text-muted")}>{l as string}</li>)}</ol>
          {p.next_status && <button className="btn btn-primary btn-block" disabled={busy === "ns"} onClick={() => run("ns", async () => { const r = await api.patch(`/admin/purchase-requests/${id}/status`, { status: p.next_status }); apply(r); return r; })}>نقل إلى «{p.statuses[p.next_status]}»</button>}
          {!["received", "cancelled", "rejected"].includes(p.status) && <button className="btn btn-outline btn-block !text-danger" onClick={() => setRej(true)}>رفض / إلغاء الطلب</button>}
          {p.order_id && <Link href={`/admin/orders/${p.order_id}`} className="block text-center text-sm font-extrabold text-brand">الطلب #{p.order_id} ←</Link>}
          {p.batch && <p className="text-center text-xs text-muted">دفعة: {p.batch}</p>}</section>
      </div>
      <Confirm open={rej} danger title="رفض الطلب" text="سيُغلق الطلب ولن يمكن إعادة فتحه." onNo={() => setRej(false)} onYes={() => { setRej(false); run("rj", async () => { const r = await api.patch(`/admin/purchase-requests/${id}/status`, { status: "rejected" }); apply(r); return r; }); }} />
    </div>
  );
}

/* ───────────────────────────── batches ───────────────────────────── */
export function Batches() {
  const [title, setTitle] = useState("");
  const { rows, extra, loading, reload } = useAdminList("/procurement-batches");
  const { run } = useAction(reload);
  const cols: Col[] = [{ key: "reference", label: "المرجع", render: (r) => <b>{r.reference}</b> }, { key: "title", label: "العنوان" }, { key: "requests_count", label: "الطلبات" }, { key: "requests_total_aed", label: "مجموع (د.إ)", render: (r) => num(r.requests_total_aed) }, { key: "status", label: "الحالة", render: (r) => <Status k={r.status} label={r.status_label} /> }, { key: "created_at", label: "التاريخ", render: (r) => dt(r.created_at) }];
  return (<div><PageHead title="دفعات الشراء" sub="جمّعي الطلبات المدفوعة وأشتري دفعة وحدة" />
    <form className="mb-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); if (title.trim()) run("c", async () => { await api.post("/admin/procurement-batches", { title }); setTitle(""); }, "تم إنشاء الدفعة"); }}><input className="input max-w-sm" placeholder="عنوان دفعة جديدة" value={title} onChange={(e) => setTitle(e.target.value)} /><button className="btn btn-primary">إنشاء</button></form>
    <DataTable cols={cols} rows={rows} loading={loading} onRow={(r) => { window.location.href = `/admin/procurement-batches/${r.id}`; }} />
    <p className="mt-2 text-xs text-muted">{Object.values(extra.statuses || {}).join(" · ")}</p></div>);
}

export function BatchDetail({ id }: { id: string }) {
  const toast = useToast();
  const [b, setB] = useState<any>(null);
  const [f, setF] = useState<any>({});
  const load = () => api.get(`/admin/procurement-batches/${id}`).then((d) => { setB(d); setF({ title: d.title, status: d.status, total_aed: d.total_aed ?? "", external_order_ref: d.external_order_ref || "", notes: d.notes || "" }); }).catch((e) => toast(errMsg(e), "err"));
  useEffect(() => { load(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  const { run } = useAction(load);
  if (!b) return <PageLoader />;
  return (<div className="space-y-4"><PageHead title={`${b.reference} — ${b.title}`} actions={<Status k={b.status} label={b.status_label} />} />
    <div className="grid items-start gap-4 lg:grid-cols-2">
      <section className="card card-pad space-y-3"><h2 className="font-extrabold">بيانات الدفعة</h2>
        <Field label="العنوان"><input className="input" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
        <Field label="الحالة"><select className="input" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}>{Object.entries(b.statuses).map(([k, l]) => <option key={k} value={k}>{l as string}</option>)}</select></Field>
        <div className="grid grid-cols-2 gap-2"><Field label="إجمالي الشراء (د.إ)"><input className="input ltr text-start" type="number" value={f.total_aed} onChange={(e) => setF({ ...f, total_aed: e.target.value })} /></Field><Field label="رقم الطلب الخارجي"><input className="input ltr text-start" value={f.external_order_ref} onChange={(e) => setF({ ...f, external_order_ref: e.target.value })} /></Field></div>
        <Field label="ملاحظات"><textarea className="input" rows={2} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
        <button className="btn btn-primary" onClick={() => run("s", () => api.patch(`/admin/procurement-batches/${id}`, f), "تم الحفظ")}>حفظ</button></section>
      <div className="space-y-4">
        <section className="card card-pad"><h2 className="mb-2 font-extrabold">طلبات الدفعة ({b.requests.length})</h2><ul className="space-y-1.5 text-sm">{b.requests.map((r: any) => <li key={r.id} className="flex items-center justify-between gap-2"><Link href={`/admin/purchase-requests/${r.id}`} className="font-bold hover:text-brand">PR-{r.id} · {r.customer}</Link><span className="flex items-center gap-2"><Status k={r.status} label={r.status_label} /><button className="text-xs font-bold text-danger" onClick={() => run("rm", () => api.post(`/admin/procurement-batches/${id}/remove/${r.id}`), "أُزيل")}>إزالة</button></span></li>)}{!b.requests.length && <li className="text-muted">فارغة.</li>}</ul></section>
        <section className="card card-pad"><h2 className="mb-2 font-extrabold">طلبات جاهزة للإضافة</h2><ul className="space-y-1.5 text-sm">{b.available_requests.map((r: any) => <li key={r.id} className="flex items-center justify-between gap-2"><span>PR-{r.id} · {r.customer?.name} · {r.platform}</span><button className="btn btn-soft btn-sm" onClick={() => run("ad", () => api.post(`/admin/procurement-batches/${id}/add/${r.id}`), "أُضيف")}>إضافة</button></li>)}{!b.available_requests.length && <li className="text-muted">لا طلبات مؤهلة (موافَق عليها/مدفوعة).</li>}</ul></section></div></div></div>);
}

/* ───────────────────────────── exchange rate ───────────────────────────── */
export function ExchangeRate() {
  const toast = useToast();
  const { extra, loading, reload } = useAdminList("/exchange-rate");
  const [f, setF] = useState<any>(null);
  useEffect(() => { if (extra.rate) setF({ rate: extra.rate, product_fee_aed: extra.product_fee_aed, accessory_fee_aed: extra.accessory_fee_aed, notes: "" }); }, [extra.rate, extra.product_fee_aed, extra.accessory_fee_aed]);
  const { run } = useAction(reload);
  if (loading || !f) return <PageLoader />;
  return (<div className="max-w-3xl space-y-4"><PageHead title="سعر الصرف والرسوم" sub="سعر درهم/ليرة ورسوم الخدمة — يُطبَّق على أسعار الزبائن فوراً" />
    <section className="card card-pad space-y-3"><div className="grid gap-3 sm:grid-cols-3"><Field label="1 د.إ = ؟ ل.س"><input className="input ltr text-start" type="number" value={f.rate} onChange={(e) => setF({ ...f, rate: e.target.value })} /></Field><Field label="رسوم المنتج (ل.س)"><input className="input ltr text-start" type="number" value={f.product_fee_aed} onChange={(e) => setF({ ...f, product_fee_aed: e.target.value })} /></Field><Field label="رسوم الإكسسوار (ل.س)"><input className="input ltr text-start" type="number" value={f.accessory_fee_aed} onChange={(e) => setF({ ...f, accessory_fee_aed: e.target.value })} /></Field></div>
      <Field label="ملاحظة"><input className="input" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
      <button className="btn btn-primary" onClick={() => run("s", () => api.put("/admin/exchange-rate", f))}>حفظ</button></section>
    <section className="card overflow-x-auto"><h2 className="p-4 pb-2 font-extrabold">السجل</h2><table className="tbl"><thead><tr><th>السعر</th><th>رسوم منتج</th><th>رسوم إكسسوار</th><th>ملاحظة</th><th>التاريخ</th></tr></thead><tbody>{extra.history.map((h: any) => <tr key={h.id}><td className="font-bold">{num(h.rate)} {h.is_current && <span className="badge badge-ok">الحالي</span>}</td><td>{num(h.product_fee_aed)}</td><td>{num(h.accessory_fee_aed)}</td><td>{h.notes}</td><td>{dt(h.created_at)}</td></tr>)}</tbody></table></section></div>);
}

/* ───────────────────────────── returns ───────────────────────────── */
export function Returns() {
  const toast = useToast();
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const { rows, meta, loading, reload } = useAdminList("/returns", { status: status || undefined, page });
  const [sel, setSel] = useState<any>(null);
  const [f, setF] = useState<any>({});
  const { run } = useAction(reload);
  const open = (r: any) => { setSel(r); setF({ status: r.status, track_status: r.track_status, refund_status: r.refund?.status || "", admin_notes: r.admin_notes || "" }); };
  const cols: Col[] = [{ key: "id", label: "#", render: (r) => <b>#{r.id}</b> }, { key: "type_label", label: "النوع" }, { key: "product_name", label: "المنتج" }, { key: "customer", label: "الزبون", render: (r) => r.customer?.name }, { key: "reason_label", label: "السبب" }, { key: "track_status_label", label: "المسار" }, { key: "status", label: "الحالة", render: (r) => <Status k={r.status} label={r.status_label} /> }, { key: "created_at", label: "التاريخ", render: (r) => dt(r.created_at) }];
  return (<div><PageHead title="الإرجاع والاستبدال" />
    <div className="mb-3"><Tabs value={status} onChange={(v) => { setStatus(v); setPage(1); }} items={[{ key: "", label: "الكل" }, { key: "pending", label: "قيد المراجعة" }, { key: "approved", label: "موافَق" }, { key: "completed", label: "مكتمل" }, { key: "rejected", label: "مرفوض" }]} /></div>
    <DataTable cols={cols} rows={rows} loading={loading} onRow={open} /><Pager meta={meta} onChange={setPage} />
    <Modal open={!!sel} onClose={() => setSel(null)} title={sel ? `${sel.type_label} #${sel.id}` : ""} size="lg" footer={<><button className="btn btn-ghost" onClick={() => setSel(null)}>إغلاق</button><button className="btn btn-primary" onClick={async () => { const r = await run("s", () => api.patch(`/admin/returns/${sel.id}`, { ...f, refund_status: f.refund_status || undefined }), "تم التحديث"); if (r) setSel(null); }}>حفظ</button></>}>
      {sel && <div className="space-y-3 text-sm"><p><b>{sel.product_name}</b> × {sel.quantity} — طلب <Link className="font-bold text-brand" href={`/admin/orders/${sel.order_id}`}>#{sel.order_id}</Link></p><p className="text-muted">{sel.customer?.name} · {sel.customer?.phone} · {sel.reason_label} {sel.notes && `— ${sel.notes}`}</p>
        {sel.exchange_size_label && <p>استبدال المقاس {sel.from_size_label} ← <b>{sel.exchange_size_label}</b></p>}{sel.pickup_at && <p>موعد الاستلام: {dt(sel.pickup_at)} · {sel.pickup_address}</p>}
        <div className="flex flex-wrap gap-2">{sel.images?.map((u: string) => <Img key={u} src={u} alt="" className="size-20 rounded-xl object-cover" />)}</div>
        <div className="grid gap-3 sm:grid-cols-3"><Field label="الحالة"><select className="input" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}>{[["pending", "قيد المراجعة"], ["approved", "موافقة"], ["rejected", "رفض"], ["completed", "مكتمل"]].map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
          <Field label="مسار الاستلام"><select className="input" value={f.track_status} onChange={(e) => setF({ ...f, track_status: e.target.value })}>{[["requested", "تم الطلب"], ["pickup_scheduled", "موعد استلام"], ["in_transit", "بالطريق"], ["received", "تم الاستلام"], ["approved", "موافق"], ["completed", "مكتمل"], ["rejected", "مرفوض"]].map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
          {sel.type === "return" && <Field label="الاسترداد"><select className="input" value={f.refund_status} onChange={(e) => setF({ ...f, refund_status: e.target.value })}><option value="">—</option>{[["requested", "مطلوب"], ["approved", "موافق"], ["processing", "قيد المعالجة"], ["refunded", "تم الاسترداد"]].map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>}</div>
        <Field label="ملاحظات الإدارة"><textarea className="input" rows={2} value={f.admin_notes} onChange={(e) => setF({ ...f, admin_notes: e.target.value })} /></Field></div>}
    </Modal></div>);
}
