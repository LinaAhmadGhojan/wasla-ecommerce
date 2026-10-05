"use client";

import { useEffect, useState } from "react";
import { Plus, Trash2, X } from "lucide-react";
import { api, ApiError, errMsg } from "@/lib/api";
import { cx } from "@/lib/format";
import { useToast } from "@/components/providers";
import { Field, Img, Modal, PageLoader, Stars, Switch, Tabs } from "@/components/ui";
import { Col, Confirm, DataTable, FieldDef, FormFields, PageHead, Pager, SearchBox, Status, YesNo, dt, money, num, useAction, useAdminList } from "./kit";

/* ───────────────────────────── reviews ───────────────────────────── */
export function Reviews() {
  const [page, setPage] = useState(1);
  const { rows, meta, loading, reload } = useAdminList("/reviews", { page });
  const { run } = useAction(reload);
  const cols: Col[] = [
    { key: "product", label: "المنتج", render: (r) => <span className="line-clamp-1 max-w-48">{r.product?.name}</span> }, { key: "user", label: "الزبون", render: (r) => r.masked_identity || r.user_email },
    { key: "rating", label: "التقييم", render: (r) => <Stars value={r.rating} /> }, { key: "body", label: "التعليق", render: (r) => <span className="line-clamp-2 max-w-64">{r.body}</span> },
    { key: "status", label: "الحالة", render: (r) => <Status k={r.status} label={r.status === "approved" ? "ظاهر" : "مخفي"} /> },
    { key: "a", label: "", render: (r) => <button className="btn btn-outline btn-sm" onClick={() => run("t", () => api.patch(`/admin/reviews/${r.id}`, { status: r.status === "approved" ? "hidden" : "approved" }), "تم")}>{r.status === "approved" ? "إخفاء" : "إظهار"}</button> },
  ];
  return <div><PageHead title="التقييمات" sub="إخفاء التقييمات المسيئة — يُعاد حساب تقييم المنتج تلقائياً" /><DataTable cols={cols} rows={rows} loading={loading} empty="لا تقييمات" /><Pager meta={meta} onChange={setPage} /></div>;
}

/* ───────────────────────────── questions ───────────────────────────── */
export function Questions() {
  const [un, setUn] = useState(true);
  const { rows, loading, reload } = useAdminList("/questions", { unanswered: un ? 1 : undefined });
  const [ans, setAns] = useState<Record<string, string>>({});
  const { run } = useAction(reload);
  return (<div><PageHead title="أسئلة وأجوبة" sub="منتجات المتجر وأطباق طلباتي" actions={<Switch checked={un} onChange={setUn} label="بدون جواب فقط" />} />
    {loading ? <PageLoader /> : !rows?.length ? <div className="card card-pad text-center text-muted">لا أسئلة.</div> : <ul className="space-y-3">{rows.map((q: any) => { const k = `${q.kind}-${q.id}`; return (
      <li key={k} className="card card-pad space-y-2"><div className="flex items-center justify-between gap-2"><b>❓ {q.question}</b><span className="badge badge-mute">{q.kind === "express" ? "طلباتي" : "متجر"}</span></div><p className="text-xs text-muted">{q.user} · {q.target} · {dt(q.created_at)}</p>
        {q.answer && <p className="rounded-xl bg-brand-tint p-2 text-sm">💬 {q.answer}</p>}
        <div className="flex gap-2"><input className="input" placeholder={q.answer ? "تعديل الجواب…" : "اكتبي الجواب…"} value={ans[k] || ""} onChange={(e) => setAns({ ...ans, [k]: e.target.value })} /><button className="btn btn-primary" disabled={!(ans[k] || "").trim()} onClick={() => run(k, async () => { await api.post(`/admin/questions/${q.kind}/${q.id}/answer`, { answer: ans[k] }); setAns({ ...ans, [k]: "" }); }, "تم الرد")}>إرسال</button></div></li>); })}</ul>}</div>);
}

/* ───────────────────────────── users ───────────────────────────── */
export function Users() {
  const toast = useToast();
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const { rows, meta, loading, reload } = useAdminList("/users", { q: q || undefined, page });
  const { rows: roles } = useAdminList("/roles");
  const [edit, setEdit] = useState<any>(null);
  const [credit, setCredit] = useState<any>(null);
  const [errs, setErrs] = useState<Record<string, string>>({});
  const fields: FieldDef[] = [
    { key: "name", label: "الاسم", required: true }, { key: "email", label: "الإيميل", required: true }, { key: "phone", label: "الهاتف" },
    { key: "role_id", label: "الدور", type: "select", options: (roles || []).map((r: any) => [r.id, r.label]) }, { key: "password", label: edit?.id ? "كلمة مرور جديدة (اختياري)" : "كلمة المرور *", type: "password" }, { key: "is_active", label: "الحساب مفعّل", type: "bool" },
  ];
  async function save() {
    setErrs({});
    try { const b = { ...edit }; if (!b.password) delete b.password; if (b.id) await api.put(`/admin/users/${b.id}`, b); else await api.post("/admin/users", b); toast("تم الحفظ"); setEdit(null); reload(); }
    catch (e) { if (e instanceof ApiError) setErrs(Object.fromEntries(Object.entries(e.errors).map(([k, v]) => [k, v[0]]))); toast(errMsg(e), "err"); }
  }
  const cols: Col[] = [{ key: "name", label: "الاسم", render: (r) => <b>{r.name}</b> }, { key: "email", label: "الإيميل", render: (r) => <span className="ltr">{r.email}</span> }, { key: "phone", label: "الهاتف" }, { key: "role_label", label: "الدور", render: (r) => <span className="badge badge-brand">{r.role_label}</span> },
    { key: "store_credit_syp", label: "الرصيد", render: (r) => money(r.store_credit_syp) }, { key: "is_active", label: "مفعّل", render: (r) => <YesNo v={r.is_active} /> }, { key: "devices_count", label: "أجهزة" },
    { key: "a", label: "", render: (r) => <span className="flex gap-1"><button className="btn btn-outline btn-sm" onClick={() => { setErrs({}); setEdit({ ...r, password: "" }); }}>تعديل</button><button className="btn btn-soft btn-sm" onClick={() => setCredit({ u: r, amount_syp: "", notes: "" })}>شحن رصيد</button></span> }];
  return (<div><PageHead title="المستخدمون" actions={<button className="btn btn-primary" onClick={() => { setErrs({}); setEdit({ is_active: true, role_id: 1, name: "", email: "", phone: "", password: "" }); }}><Plus size={16} /> مستخدم</button>} />
    <div className="mb-3"><SearchBox value={q} onChange={(v) => { setQ(v); setPage(1); }} /></div><DataTable cols={cols} rows={rows} loading={loading} /><Pager meta={meta} onChange={setPage} />
    <Modal open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? "تعديل مستخدم" : "مستخدم جديد"} size="lg" footer={<><button className="btn btn-ghost" onClick={() => setEdit(null)}>إلغاء</button><button className="btn btn-primary" onClick={save}>حفظ</button></>}>{edit && <FormFields fields={fields} value={edit} onChange={setEdit} errors={errs} />}</Modal>
    <Modal open={!!credit} onClose={() => setCredit(null)} title={`شحن رصيد — ${credit?.u.name}`} size="sm" footer={<><button className="btn btn-ghost" onClick={() => setCredit(null)}>إلغاء</button><button className="btn btn-primary" onClick={async () => { try { const r = await api.post(`/admin/users/${credit.u.id}/add-credit`, { amount_syp: credit.amount_syp, notes: credit.notes }); toast(r.message); setCredit(null); reload(); } catch (e) { toast(errMsg(e), "err"); } }}>شحن</button></>}>
      {credit && <div className="space-y-3"><p className="text-sm text-muted">الرصيد الحالي: {money(credit.u.store_credit_syp)}</p><Field label="المبلغ (ل.س)"><input className="input ltr text-start" type="number" value={credit.amount_syp} onChange={(e) => setCredit({ ...credit, amount_syp: e.target.value })} /></Field><Field label="ملاحظة"><input className="input" value={credit.notes} onChange={(e) => setCredit({ ...credit, notes: e.target.value })} /></Field></div>}</Modal></div>);
}

/* ───────────────────────────── errands ───────────────────────────── */
const SVC: Record<string, string> = { local_errand: "مشوار", parcel_receive: "استلام طرد", parcel_send: "إرسال طرد" };
export function Errands() {
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const { rows, meta, loading, reload } = useAdminList("/errands", { status: status || undefined, page });
  const [sel, setSel] = useState<any>(null);
  const { run } = useAction(reload);
  const cols: Col[] = [{ key: "reference", label: "المرجع", render: (r) => <b className="ltr">{r.reference}</b> }, { key: "service_type", label: "الخدمة", render: (r) => SVC[r.service_type] }, { key: "customer", label: "الزبون" }, { key: "contact_phone", label: "الهاتف" },
    { key: "route", label: "المسار", render: (r) => r.origin_governorate ? `${r.origin_governorate} ← ${r.destination_governorate}` : "محلي" }, { key: "quote_total_syp", label: "الأجرة", render: (r) => money(r.quote_total_syp) }, { key: "urgency", label: "", render: (r) => r.urgency === "urgent" ? <span className="badge badge-bad">مستعجل</span> : null },
    { key: "status", label: "الحالة", render: (r) => <Status k={r.status} label={r.status} /> }, { key: "created_at", label: "التاريخ", render: (r) => dt(r.created_at) }];
  return (<div><PageHead title="طلبات المشاوير والشحن" /><div className="mb-3"><Tabs value={status} onChange={(v) => { setStatus(v); setPage(1); }} items={[{ key: "", label: "الكل" }, { key: "pending", label: "جديد" }, { key: "accepted", label: "مقبول" }, { key: "shopping", label: "قيد التنفيذ" }, { key: "delivered", label: "تم" }, { key: "cancelled", label: "ملغى" }]} /></div>
    <DataTable cols={cols} rows={rows} loading={loading} onRow={setSel} /><Pager meta={meta} onChange={setPage} />
    <Modal open={!!sel} onClose={() => setSel(null)} title={sel?.reference} size="md" footer={<button className="btn btn-ghost" onClick={() => setSel(null)}>إغلاق</button>}>
      {sel && <div className="space-y-3 text-sm"><p><b>{SVC[sel.service_type]}</b> · {sel.customer} · <span className="ltr">{sel.contact_phone}</span></p><p>📍 {sel.delivery_address}</p>{sel.customer_note && <p className="rounded-lg bg-amber-50 p-2">📝 {sel.customer_note}</p>}
        {sel.items?.length > 0 && <ul className="list-disc ps-5">{sel.items.map((i: any, k: number) => <li key={k}>{i.name} × {i.qty}{i.note && ` (${i.note})`}</li>)}</ul>}{sel.store_name && <p>المتجر: {sel.store_name}</p>}{sel.budget_syp && <p>ميزانية: {money(sel.budget_syp)}</p>}
        {sel.parcel_description && <p>الطرد: {sel.parcel_description} ({sel.parcel_size}) · {sel.shipping_carrier}{sel.origin_details && ` · المرسل: ${sel.origin_details}`}</p>}
        <div className="flex flex-wrap gap-1.5 border-t border-line pt-3">{["pending", "accepted", "shopping", "delivered", "cancelled"].map((s) => <button key={s} className={cx("chip", sel.status === s && "chip-on")} onClick={async () => { await run("s", () => api.patch(`/admin/errands/${sel.id}`, { status: s }), "تم التحديث"); setSel({ ...sel, status: s }); }}>{s}</button>)}</div></div>}</Modal></div>);
}

/* ───────────────────────────── express orders ───────────────────────────── */
export function ExpressOrders() {
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const { rows, meta, loading, reload } = useAdminList("/express-orders", { status: status || undefined, page });
  const { run } = useAction(reload);
  const [cancel, setCancel] = useState<any>(null);
  const NEXT: Record<string, string> = { pending: "preparing", preparing: "out_for_delivery", out_for_delivery: "delivered" };
  const NL: Record<string, string> = { preparing: "بدء التحضير", out_for_delivery: "خرج للتوصيل", delivered: "تم التسليم" };
  const cols: Col[] = [{ key: "reference", label: "المرجع", render: (r) => <b className="ltr">{r.reference}</b> }, { key: "store", label: "المطعم", render: (r) => r.store?.name }, { key: "customer", label: "الزبون", render: (r) => <span>{r.customer?.name}<br /><small className="ltr text-muted">{r.contact_phone}</small></span> },
    { key: "items", label: "الأطباق", render: (r) => <span className="text-xs">{r.items.map((i: any) => `${i.name}×${i.quantity}`).join("، ")}</span> }, { key: "total_syp", label: "الإجمالي", render: (r) => <b>{money(r.total_syp)}</b> }, { key: "status", label: "الحالة", render: (r) => <Status k={r.status} label={r.status_label} /> },
    { key: "a", label: "", render: (r) => <span className="flex gap-1">{NEXT[r.status] && <button className="btn btn-primary btn-sm" onClick={() => run("n", () => api.patch(`/admin/express-orders/${r.id}/status`, { status: NEXT[r.status] }), "تم")}>{NL[NEXT[r.status]]}</button>}{["pending", "preparing"].includes(r.status) && <button className="btn btn-ghost btn-sm !text-danger" onClick={() => setCancel({ id: r.id, reason: "" })}>إلغاء</button>}</span> }];
  return (<div><PageHead title="طلبات الطعام (طلباتي)" sub="دفع عند الاستلام — تأكيد، تحضير، توصيل" /><div className="mb-3"><Tabs value={status} onChange={(v) => { setStatus(v); setPage(1); }} items={[{ key: "", label: "الكل" }, { key: "pending", label: "جديد" }, { key: "preparing", label: "تحضير" }, { key: "out_for_delivery", label: "بالطريق" }, { key: "delivered", label: "مسلَّم" }, { key: "cancelled", label: "ملغى" }]} /></div>
    <DataTable cols={cols} rows={rows} loading={loading} empty="لا طلبات" /><Pager meta={meta} onChange={setPage} />
    <Modal open={!!cancel} onClose={() => setCancel(null)} title="إلغاء الطلب" size="sm" footer={<><button className="btn btn-ghost" onClick={() => setCancel(null)}>رجوع</button><button className="btn btn-danger" onClick={async () => { await run("c", () => api.patch(`/admin/express-orders/${cancel.id}/status`, { status: "cancelled", reason: cancel.reason || undefined }), "تم الإلغاء"); setCancel(null); }}>إلغاء الطلب</button></>}>{cancel && <Field label="السبب"><input className="input" value={cancel.reason} onChange={(e) => setCancel({ ...cancel, reason: e.target.value })} /></Field>}</Modal></div>);
}

/* ───────────────────────────── express pricing ───────────────────────────── */
export function ExpressPricing() {
  const { extra, loading, reload } = useAdminList("/express-pricing");
  const [f, setF] = useState<any>(null);
  const [routes, setRoutes] = useState<any[]>([]);
  useEffect(() => {
    const d = extra; if (!d.local_errand) return;
    const o: any = { local_base_fee: d.local_errand.base_fee_syp, local_per_item: d.local_errand.per_item_syp, local_urgent_multiplier: d.local_errand.urgent_multiplier, same_governorate_fee: d.same_governorate_fee_syp, default_inter_fee: d.default_inter_governorate_fee_syp };
    Object.entries(d.local_errand.category_fees).forEach(([k, v]) => (o[`cat_${k}`] = v));
    Object.entries(d.parcel_sizes).forEach(([k, v]) => (o[`size_${k}`] = v));
    d.carriers.forEach((c: any) => { o[`carrier_${c.key}_available`] = c.available; o[`carrier_${c.key}_markup`] = c.fee_markup_syp; });
    setF(o); setRoutes(d.governorate_routes || []);
  }, [extra]);
  const { run } = useAction(reload);
  if (loading || !f) return <PageLoader />;
  const num_ = (k: string, l: string) => <Field key={k} label={l}><input className="input ltr text-start" type="number" step="any" value={f[k] ?? ""} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></Field>;
  const CATS: [string, string][] = [["grocery", "بقالة"], ["pharmacy", "صيدلية"], ["produce", "خضار"], ["household", "أدوات منزلية"], ["other", "أخرى"]];
  const SIZES: [string, string][] = [["small", "صغير"], ["medium", "متوسط"], ["large", "كبير"], ["unknown", "غير محدد"]];
  return (<div className="max-w-4xl space-y-4"><PageHead title="تسعير المشاوير والشحن" sub="بالليرة السورية — يظهر للزبون فوراً في عرض السعر" actions={<button className="btn btn-primary" onClick={() => run("s", () => api.put("/admin/express-pricing", { ...f, routes }), "تم الحفظ")}>حفظ كل التسعير</button>} />
    <section className="card card-pad space-y-3"><h2 className="font-extrabold">المشوار المحلي</h2><div className="grid gap-3 sm:grid-cols-3">{num_("local_base_fee", "الأجرة الأساسية")}{num_("local_per_item", "لكل غرض إضافي")}{num_("local_urgent_multiplier", "مضاعف الاستعجال")}</div>
      <div className="grid gap-3 sm:grid-cols-5">{CATS.map(([k, l]) => num_(`cat_${k}`, l))}</div></section>
    <section className="card card-pad space-y-3"><h2 className="font-extrabold">الطرود</h2><div className="grid gap-3 sm:grid-cols-4">{SIZES.map(([k, l]) => num_(`size_${k}`, `حجم ${l}`))}</div><div className="grid gap-3 sm:grid-cols-2">{num_("same_governorate_fee", "نفس المحافظة")}{num_("default_inter_fee", "بين محافظتين (افتراضي)")}</div>
      <h3 className="pt-2 text-sm font-extrabold">شركات الشحن</h3><div className="grid gap-3 sm:grid-cols-2">{extra.carriers.map((c: any) => <div key={c.key} className="space-y-2 rounded-2xl bg-brand-tint p-3"><b className="text-sm">{c.label}</b><Switch checked={!!f[`carrier_${c.key}_available`]} onChange={(v) => setF({ ...f, [`carrier_${c.key}_available`]: v })} label="متاحة" />{num_(`carrier_${c.key}_markup`, "إضافة على السعر")}</div>)}</div></section>
    <section className="card card-pad space-y-2"><div className="flex items-center justify-between"><h2 className="font-extrabold">مسارات المحافظات</h2><button className="btn btn-soft btn-sm" onClick={() => setRoutes([...routes, { from: "", to: "", fee_syp: "", carrier: "qadmous" }])}><Plus size={14} /> مسار</button></div>
      {routes.map((r, i) => <div key={i} className="flex flex-wrap gap-2"><input className="input !w-32" placeholder="من" value={r.from} onChange={(e) => setRoutes(routes.map((x, j) => j === i ? { ...x, from: e.target.value } : x))} /><input className="input !w-32" placeholder="إلى" value={r.to} onChange={(e) => setRoutes(routes.map((x, j) => j === i ? { ...x, to: e.target.value } : x))} /><input className="input ltr !w-32 text-start" type="number" placeholder="الأجرة" value={r.fee_syp} onChange={(e) => setRoutes(routes.map((x, j) => j === i ? { ...x, fee_syp: e.target.value } : x))} />
        <select className="input !w-40" value={r.carrier} onChange={(e) => setRoutes(routes.map((x, j) => j === i ? { ...x, carrier: e.target.value } : x))}>{extra.carriers.map((c: any) => <option key={c.key} value={c.key}>{c.label}</option>)}</select><button className="btn btn-ghost btn-sm !text-danger" onClick={() => setRoutes(routes.filter((_, j) => j !== i))}><Trash2 size={15} /></button></div>)}</section></div>);
}

/* ───────────────────────────── outbox ───────────────────────────── */
export function Outbox() {
  const [ch, setCh] = useState("");
  const [page, setPage] = useState(1);
  const { rows, meta, loading } = useAdminList("/outbox", { channel: ch || undefined, page });
  const [sel, setSel] = useState<any>(null);
  const cols: Col[] = [{ key: "channel", label: "القناة", render: (r) => <span className="badge badge-brand">{r.channel}</span> }, { key: "to", label: "إلى", render: (r) => <span className="ltr">{r.to}</span> }, { key: "subject", label: "الموضوع" }, { key: "status", label: "الحالة", render: (r) => <Status k={r.status} label={r.status} /> }, { key: "created_at", label: "التاريخ", render: (r) => dt(r.created_at) }];
  return (<div><PageHead title="الرسائل الصادرة" sub="كل إيميل / OTP / واتساب يُرسل — يظهر هنا عند عدم وجود بوابة إرسال فعلية" />
    <div className="mb-3"><Tabs value={ch} onChange={(v) => { setCh(v); setPage(1); }} items={[{ key: "", label: "الكل" }, { key: "mail", label: "إيميل" }, { key: "whatsapp", label: "واتساب" }, { key: "push", label: "إشعار" }]} /></div>
    <DataTable cols={cols} rows={rows} loading={loading} onRow={setSel} /><Pager meta={meta} onChange={setPage} />
    <Modal open={!!sel} onClose={() => setSel(null)} title={sel?.subject || "رسالة"} footer={<button className="btn btn-ghost" onClick={() => setSel(null)}>إغلاق</button>}>{sel && <pre className="whitespace-pre-wrap text-sm leading-relaxed">{sel.body}</pre>}</Modal></div>);
}

/* ───────────────────────────── settings ───────────────────────────── */
export function SettingsPage() {
  const { extra, loading, reload } = useAdminList("/settings");
  const [f, setF] = useState<any>(null);
  useEffect(() => {
    if (!extra.settings) return;
    const s = extra.settings;
    setF({ store_name: s.store_name || "", whatsapp_support: s.whatsapp_support || "", display_currency: s.display_currency || "", default_delivery_fee: s.default_delivery_fee ?? "", syriatel_number: s.syriatel_number || "", mtn_number: s.mtn_number || "", sham_number: s.sham_number || "", bank_iban: s.bank_iban || "", bank_holder: s.bank_holder || "",
      maintenance_mode: !!s.maintenance_mode, show_out_of_stock: !!s.show_out_of_stock, allow_guest_cart: s.allow_guest_cart !== false, show_prices_in_syp: s.show_prices_in_syp !== false,
      payment_methods: extra.payment_methods_enabled, home_sections: extra.home_sections, home_section_limit: extra.home_section_limit, review_reward_text_syp: extra.review_rewards.text_syp, review_reward_photo_syp: extra.review_rewards.with_photo_syp, return_days_default: extra.return_days_default, exchange_days_default: extra.exchange_days_default });
  }, [extra]);
  const { run } = useAction(reload);
  const [tab, setTab] = useState<"general" | "payments" | "home" | "policy">("general");
  if (loading || !f) return <PageLoader />;
  const txt = (k: string, l: string, ltr = false) => <Field key={k} label={l}><input className={cx("input", ltr && "ltr text-start")} value={f[k] ?? ""} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></Field>;
  return (<div className="max-w-4xl space-y-4"><PageHead title="إعدادات المتجر" actions={<button className="btn btn-primary" onClick={() => run("s", () => api.put("/admin/settings", f))}>حفظ</button>} />
    <Tabs value={tab} onChange={setTab} items={[{ key: "general", label: "عام" }, { key: "payments", label: "طرق الدفع" }, { key: "home", label: "أقسام الرئيسية" }, { key: "policy", label: "المكافآت والإرجاع" }]} />
    {tab === "general" && <section className="card card-pad space-y-3"><div className="grid gap-3 sm:grid-cols-2">{txt("store_name", "اسم المتجر")}{txt("whatsapp_support", "واتساب الدعم", true)}{txt("default_delivery_fee", "رسوم التوصيل الافتراضية")}{txt("display_currency", "عملة العرض")}</div>
      <div className="grid gap-2 sm:grid-cols-2">{([["maintenance_mode", "وضع الصيانة"], ["show_out_of_stock", "إظهار النافد"], ["allow_guest_cart", "سلة الضيف"], ["show_prices_in_syp", "الأسعار بالليرة"]] as const).map(([k, l]) => <Switch key={k} checked={!!f[k]} onChange={(v) => setF({ ...f, [k]: v })} label={l} />)}</div></section>}
    {tab === "payments" && <section className="card card-pad space-y-3"><h2 className="font-extrabold">الطرق المفعّلة عند الدفع</h2><div className="grid gap-2 sm:grid-cols-2">{Object.entries(extra.payment_methods).map(([k, l]) => <Switch key={k} checked={f.payment_methods.includes(k)} onChange={(v) => setF({ ...f, payment_methods: v ? [...f.payment_methods, k] : f.payment_methods.filter((x: string) => x !== k) })} label={l as string} />)}</div>
      <div className="grid gap-3 sm:grid-cols-2">{txt("syriatel_number", "رقم سيريتل", true)}{txt("mtn_number", "رقم MTN", true)}{txt("sham_number", "حساب شام كاش", true)}{txt("bank_iban", "IBAN", true)}{txt("bank_holder", "اسم صاحب الحساب")}</div></section>}
    {tab === "home" && <section className="card card-pad space-y-3"><Field label="عدد المنتجات بكل قسم (4–24)"><input className="input ltr !w-28 text-start" type="number" value={f.home_section_limit} onChange={(e) => setF({ ...f, home_section_limit: e.target.value })} /></Field>
      {Object.entries(f.home_sections).map(([k, s]: any) => <div key={k} className="grid items-end gap-2 rounded-2xl bg-brand-tint p-3 sm:grid-cols-[auto_1fr_1fr]"><Switch checked={s.enabled} onChange={(v) => setF({ ...f, home_sections: { ...f.home_sections, [k]: { ...s, enabled: v } } })} label={k} /><input className="input" value={s.eyebrow} onChange={(e) => setF({ ...f, home_sections: { ...f.home_sections, [k]: { ...s, eyebrow: e.target.value } } })} /><input className="input" value={s.title} onChange={(e) => setF({ ...f, home_sections: { ...f.home_sections, [k]: { ...s, title: e.target.value } } })} /></div>)}</section>}
    {tab === "policy" && <section className="card card-pad"><div className="grid gap-3 sm:grid-cols-2">{txt("review_reward_text_syp", "مكافأة تقييم نصي (ل.س)", true)}{txt("review_reward_photo_syp", "مكافأة تقييم بصورة (ل.س)", true)}{txt("return_days_default", "مدة الإرجاع (يوم)", true)}{txt("exchange_days_default", "مدة الاستبدال (يوم)", true)}</div></section>}</div>);
}

/* ───────────────────────────── attributes ───────────────────────────── */
export function Attributes() {
  const toast = useToast();
  const { rows, loading, reload } = useAdminList("/attributes");
  const [name, setName] = useState("");
  const [nv, setNv] = useState<Record<number, string>>({});
  const [del, setDel] = useState<any>(null);
  const { run } = useAction(reload);
  return (<div className="max-w-3xl"><PageHead title="الخصائص" sub="مثل اللون والمقاس والمادة" />
    <form className="mb-4 flex gap-2" onSubmit={(e) => { e.preventDefault(); if (name.trim()) run("c", async () => { await api.post("/admin/attributes", { name }); setName(""); }, "تمت الإضافة"); }}><input className="input" placeholder="اسم خاصية جديدة" value={name} onChange={(e) => setName(e.target.value)} /><button className="btn btn-primary">إضافة</button></form>
    {loading ? <PageLoader /> : <ul className="space-y-3">{rows!.map((a: any) => <li key={a.id} className="card card-pad space-y-2"><div className="flex items-center justify-between"><b>{a.name}</b><button className="btn btn-ghost btn-sm !text-danger" onClick={() => setDel(a)}><Trash2 size={15} /></button></div>
      <div className="flex flex-wrap gap-1.5">{(a.values || []).map((v: any) => <span key={v.id} className="chip">{v.value}<button aria-label="حذف" onClick={() => run("d", () => api.delete(`/admin/attributes/${a.id}/values/${v.id}`), "حُذفت")}><X size={12} /></button></span>)}</div>
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if ((nv[a.id] || "").trim()) run("v", async () => { await api.post(`/admin/attributes/${a.id}/values`, { value: nv[a.id] }); setNv({ ...nv, [a.id]: "" }); }, "أُضيفت"); }}><input className="input !min-h-9" placeholder="قيمة جديدة" value={nv[a.id] || ""} onChange={(e) => setNv({ ...nv, [a.id]: e.target.value })} /><button className="btn btn-soft btn-sm">إضافة</button></form></li>)}</ul>}
    <Confirm open={!!del} danger title="حذف الخاصية" text={`حذف «${del?.name}» وكل قيمها؟`} onNo={() => setDel(null)} onYes={() => { run("x", () => api.delete(`/admin/attributes/${del.id}`), "حُذفت"); setDel(null); toast("", "info"); }} /></div>);
}
