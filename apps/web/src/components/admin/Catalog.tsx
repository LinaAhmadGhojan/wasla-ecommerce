"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { MessageCircle, Plus, Trash2 } from "lucide-react";
import { api, ApiError, errMsg, toForm } from "@/lib/api";
import { cx } from "@/lib/format";
import { useToast } from "@/components/providers";
import { Field, Img, Modal, PageLoader, Switch } from "@/components/ui";
import { Col, Confirm, DataTable, FieldDef, FormFields, ImageField, PageHead, Pager, ResourceManager, SearchBox, Status, YesNo, dt, money, num, useAction, useAdminList } from "./kit";

/* ───────────────────────────── simple resources ───────────────────────────── */
const STATUS_OPTS: [string, string][] = [["pending", "قيد المراجعة"], ["active", "فعّال"], ["approved", "معتمد"], ["suspended", "موقوف"]];

export const RESOURCES: Record<string, { title: string; sub?: string; path: string; cols: Col[]; fields: FieldDef[]; filters?: any; canDelete?: boolean }> = {
  categories: { title: "التصنيفات", path: "/categories", cols: [{ key: "name", label: "الاسم", render: (r) => <b>{r.name}</b> }, { key: "parent_name", label: "الأب", render: (r) => r.parent_name || "—" }, { key: "slug", label: "Slug" }, { key: "is_active", label: "فعّال", render: (r) => <YesNo v={r.is_active} /> }],
    fields: [{ key: "name", label: "الاسم", required: true }, { key: "slug", label: "Slug" }, { key: "parent_id", label: "التصنيف الأب", type: "select", optionsFrom: { path: "/categories", label: "name" } }, { key: "icon", label: "أيقونة" }, { key: "image", label: "صورة", type: "image" }, { key: "description", label: "الوصف", type: "textarea" }, { key: "is_active", label: "فعّال", type: "bool", default: true }] },
  brands: { title: "البراندات", path: "/brands", cols: [{ key: "logo", label: "", render: (r) => r.logo ? <Img src={r.logo.startsWith("/") ? r.logo : `/storage/${r.logo}`} alt="" className="size-9 rounded-lg object-contain" /> : null }, { key: "name", label: "الاسم", render: (r) => <b>{r.name}</b> }, { key: "slug", label: "Slug" }, { key: "is_active", label: "فعّال", render: (r) => <YesNo v={r.is_active} /> }],
    fields: [{ key: "name", label: "الاسم", required: true }, { key: "slug", label: "Slug" }, { key: "logo", label: "الشعار", type: "image" }, { key: "banner", label: "البانر", type: "image" }, { key: "description", label: "الوصف", type: "textarea" }, { key: "is_active", label: "فعّال", type: "bool", default: true }] },
  vendors: { title: "المتاجر (البائعون)", path: "/vendors", cols: [{ key: "store_name", label: "المتجر", render: (r) => <b>{r.store_name}</b> }, { key: "owner_name", label: "المالك" }, { key: "commission_rate", label: "العمولة %" }, { key: "status", label: "الحالة", render: (r) => <Status k={r.status} label={r.status} /> }, { key: "is_featured", label: "مميز", render: (r) => <YesNo v={r.is_featured} /> }],
    fields: [{ key: "owner_id", label: "المالك", type: "select", required: true, optionsFrom: { path: "/users", label: "name" } }, { key: "store_name", label: "اسم المتجر", required: true }, { key: "slug", label: "Slug" }, { key: "legal_name", label: "الاسم القانوني" }, { key: "contact_name", label: "المسؤول" }, { key: "contact_email", label: "إيميل" }, { key: "contact_phone", label: "هاتف" }, { key: "commission_rate", label: "العمولة %", type: "number", required: true, default: 10 }, { key: "delivery_fee", label: "رسوم التوصيل (د.إ)", type: "number" }, { key: "status", label: "الحالة", type: "select", options: STATUS_OPTS, default: "active", required: true }, { key: "area", label: "المنطقة" }, { key: "street_address", label: "العنوان" }, { key: "logo", label: "الشعار", type: "image" }, { key: "banner", label: "البانر", type: "image" }, { key: "description", label: "الوصف", type: "textarea" }, { key: "return_policy", label: "سياسة الإرجاع", type: "textarea" }, { key: "is_featured", label: "مميز", type: "bool" }, { key: "is_verified", label: "موثّق", type: "bool" }, { key: "is_open", label: "مفتوح", type: "bool", default: true }] },
  collections: { title: "المجموعات", path: "/collections", cols: [{ key: "name", label: "الاسم", render: (r) => <b>{r.name}</b> }, { key: "products_count", label: "منتجات" }, { key: "sort_order", label: "الترتيب" }, { key: "is_active", label: "فعّال", render: (r) => <YesNo v={r.is_active} /> }],
    fields: [{ key: "name", label: "الاسم", required: true }, { key: "slug", label: "Slug" }, { key: "sort_order", label: "الترتيب", type: "number", default: 0 }, { key: "image", label: "صورة", type: "image" }, { key: "description", label: "الوصف", type: "textarea" }, { key: "is_active", label: "فعّال", type: "bool", default: true }] },
  "external-platforms": { title: "المنصات العالمية", path: "/external-platforms", cols: [{ key: "name", label: "المنصة", render: (r) => <b>{r.name}</b> }, { key: "currency", label: "العملة" }, { key: "commission_rate", label: "عمولة" }, { key: "markup_rate", label: "هامش" }, { key: "status", label: "الحالة" }, { key: "is_active", label: "فعّالة", render: (r) => <YesNo v={r.is_active} /> }],
    fields: [{ key: "name", label: "الاسم", required: true }, { key: "slug", label: "Slug" }, { key: "website", label: "الموقع" }, { key: "currency", label: "العملة", default: "USD" }, { key: "country", label: "الدولة" }, { key: "type", label: "النوع" }, { key: "status", label: "الحالة", default: "active" }, { key: "commission_rate", label: "عمولة", type: "number" }, { key: "markup_rate", label: "هامش", type: "number" }, { key: "logo", label: "الشعار", type: "image" }, { key: "is_active", label: "فعّالة", type: "bool", default: true }] },
  coupons: { title: "الكوبونات", path: "/coupons", cols: [{ key: "code", label: "الكود", render: (r) => <b className="ltr">{r.code}</b> }, { key: "name", label: "الاسم" }, { key: "type", label: "النوع", render: (r) => r.type === "percent" ? "نسبة %" : "ثابت" }, { key: "value", label: "القيمة" }, { key: "used_count", label: "استخدام", render: (r) => `${r.used_count ?? 0}/${r.usage_limit ?? "∞"}` }, { key: "ends_at", label: "ينتهي", render: (r) => dt(r.ends_at) }, { key: "is_active", label: "فعّال", render: (r) => <YesNo v={r.is_active} /> }],
    fields: [{ key: "code", label: "الكود", required: true }, { key: "name", label: "الاسم" }, { key: "type", label: "النوع", type: "select", options: [["percent", "نسبة %"], ["fixed", "مبلغ ثابت (د.إ)"]], default: "percent" }, { key: "value", label: "القيمة", type: "number", required: true }, { key: "min_subtotal", label: "حد أدنى للطلب", type: "number" }, { key: "max_discount", label: "أقصى خصم", type: "number" }, { key: "usage_limit", label: "حد الاستخدام", type: "number" }, { key: "starts_at", label: "يبدأ", type: "datetime" }, { key: "ends_at", label: "ينتهي", type: "datetime" }, { key: "is_active", label: "فعّال", type: "bool", default: true }] },
  "express/categories": { title: "تصنيفات طلباتي", path: "/express-categories", cols: [{ key: "icon", label: "" }, { key: "name", label: "الاسم", render: (r) => <b>{r.name}</b> }, { key: "slug", label: "Slug" }, { key: "sort_order", label: "الترتيب" }, { key: "is_active", label: "فعّال", render: (r) => <YesNo v={r.is_active} /> }],
    fields: [{ key: "name", label: "الاسم", required: true }, { key: "slug", label: "Slug" }, { key: "icon", label: "إيموجي" }, { key: "sort_order", label: "الترتيب", type: "number", default: 0 }, { key: "image", label: "صورة", type: "image" }, { key: "description", label: "الوصف", type: "textarea" }, { key: "is_active", label: "فعّال", type: "bool", default: true }] },
  "express/stores": { title: "متاجر ومطاعم طلباتي", path: "/express-stores", cols: [{ key: "store_name", label: "المتجر", render: (r) => <b>{r.store_name}</b> }, { key: "category_name", label: "التصنيف" }, { key: "cuisine", label: "المطبخ" }, { key: "delivery_fee_syp", label: "التوصيل", render: (r) => money(r.delivery_fee_syp) }, { key: "rating", label: "★" }, { key: "status", label: "الحالة", render: (r) => <Status k={r.status} label={r.status} /> }, { key: "is_open", label: "مفتوح", render: (r) => <YesNo v={r.is_open} /> }],
    fields: [{ key: "store_name", label: "الاسم", required: true }, { key: "slug", label: "Slug" }, { key: "express_category_id", label: "التصنيف", type: "select", optionsFrom: { path: "/express-categories", label: "name" } }, { key: "cuisine", label: "المطبخ" }, { key: "area", label: "المنطقة" }, { key: "street_address", label: "العنوان" }, { key: "delivery_fee_syp", label: "رسوم التوصيل (ل.س)", type: "number", default: 5000 }, { key: "eta_min_minutes", label: "أقل وقت (د)", type: "number", default: 20 }, { key: "eta_max_minutes", label: "أقصى وقت (د)", type: "number", default: 35 }, { key: "commission_rate", label: "العمولة %", type: "number", default: 15 }, { key: "status", label: "الحالة", type: "select", options: STATUS_OPTS, default: "active" }, { key: "logo", label: "شعار", type: "image" }, { key: "banner", label: "صورة الغلاف", type: "image" }, { key: "description", label: "الوصف", type: "textarea" }, { key: "is_featured", label: "مميز", type: "bool" }, { key: "is_verified", label: "موثّق", type: "bool" }, { key: "is_open", label: "مفتوح", type: "bool", default: true }] },
  "whatsapp-groups": { title: "مجموعات واتساب", path: "/whatsapp-groups", cols: [{ key: "name", label: "الاسم", render: (r) => <b>{r.name}</b> }, { key: "admin_phone", label: "رقم المسؤول", render: (r) => <span className="ltr">{r.admin_phone}</span> }, { key: "whatsapp_chat_id", label: "Chat ID", render: (r) => <span className="ltr text-xs">{r.whatsapp_chat_id || "—"}</span> }, { key: "is_default", label: "افتراضية", render: (r) => <YesNo v={r.is_default} /> }, { key: "is_active", label: "فعّالة", render: (r) => <YesNo v={r.is_active} /> }],
    fields: [{ key: "name", label: "الاسم", required: true }, { key: "invite_link", label: "رابط الدعوة" }, { key: "whatsapp_chat_id", label: "Chat ID (…@g.us)" }, { key: "admin_phone", label: "رقم المسؤول (بدون +)" }, { key: "message_template", label: "قالب الرسالة", type: "textarea" }, { key: "is_default", label: "افتراضية", type: "bool" }, { key: "is_active", label: "فعّالة", type: "bool", default: true }] },
  "whatsapp-messages": { title: "قوالب رسائل واتساب", path: "/whatsapp-messages", cols: [{ key: "title", label: "العنوان", render: (r) => <b>{r.title}</b> }, { key: "category", label: "الفئة" }, { key: "body", label: "النص", render: (r) => <span className="line-clamp-1 max-w-80">{r.body}</span> }, { key: "is_active", label: "فعّال", render: (r) => <YesNo v={r.is_active} /> }],
    fields: [{ key: "title", label: "العنوان", required: true }, { key: "category", label: "الفئة" }, { key: "sort_order", label: "الترتيب", type: "number", default: 0 }, { key: "body", label: "النص", type: "textarea", required: true }, { key: "is_active", label: "فعّال", type: "bool", default: true }] },
};

export function ResourcePage({ name }: { name: string }) {
  const r = RESOURCES[name];
  if (!r) return <div className="card card-pad text-center">صفحة غير موجودة</div>;
  return <ResourceManager key={name} title={r.title} sub={r.sub} path={r.path} cols={r.cols} fields={r.fields} filters={r.filters} />;
}

/* ───────────────────────────── express items ───────────────────────────── */
const ITEM_FIELDS: FieldDef[] = [
  { key: "name", label: "اسم الطبق", required: true }, { key: "express_store_id", label: "المتجر", type: "select", required: true, optionsFrom: { path: "/express-stores", label: "store_name" } },
  { key: "express_category_id", label: "التصنيف", type: "select", optionsFrom: { path: "/express-categories", label: "name" } }, { key: "unit_label", label: "وحدة (ساندويش، علبة…)" },
  { key: "price_syp", label: "السعر (ل.س)", type: "number", required: true }, { key: "sale_price_syp", label: "سعر العرض (ل.س)", type: "number" }, { key: "eta_min_minutes", label: "وقت التحضير (د)", type: "number" }, { key: "sort_order", label: "الترتيب", type: "number", default: 0 },
  { key: "image", label: "صورة", type: "image" }, { key: "description", label: "الوصف", type: "textarea" }, { key: "serving_note", label: "ملاحظة التقديم" }, { key: "ingredients", label: "المكونات", type: "textarea" },
  { key: "is_offer", label: "عرض", type: "bool" }, { key: "is_featured", label: "مميز", type: "bool" }, { key: "is_active", label: "فعّال", type: "bool", default: true },
];

export function ExpressItems() {
  const toast = useToast();
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const { rows, meta, loading, reload } = useAdminList("/express-items", { q: q || undefined, page });
  const [edit, setEdit] = useState<any>(null);
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [del, setDel] = useState<any>(null);
  const blank = () => ({ ...Object.fromEntries(ITEM_FIELDS.map((f) => [f.key, f.default ?? (f.type === "bool" ? false : "")])), variants: [], extras: [] });
  async function open(r?: any) {
    setErrs({});
    if (!r) return setEdit(blank());
    try { const d = await api.get(`/admin/express-items/${r.id}`); setEdit({ ...blank(), ...d, variants: d.variants || [], extras: d.extras || [] }); } catch (e) { toast(errMsg(e), "err"); }
  }
  async function save() {
    try { if (edit.id) await api.put(`/admin/express-items/${edit.id}`, edit); else await api.post("/admin/express-items", edit); toast("تم الحفظ"); setEdit(null); reload(); }
    catch (e) { if (e instanceof ApiError) setErrs(Object.fromEntries(Object.entries(e.errors).map(([k, v]) => [k, v[0]]))); toast(errMsg(e), "err"); }
  }
  const cols: Col[] = [{ key: "image", label: "", render: (r) => <Img src={r.image} alt="" className="size-10 rounded-lg object-cover" fallback="🍽️" /> }, { key: "name", label: "الطبق", render: (r) => <b>{r.name}</b> }, { key: "store_name", label: "المتجر" }, { key: "price_syp", label: "السعر", render: (r) => money(r.price_syp) },
    { key: "variants", label: "أحجام", render: (r) => r.variants?.length || 0 }, { key: "extras", label: "إضافات", render: (r) => r.extras?.length || 0 }, { key: "is_offer", label: "عرض", render: (r) => <YesNo v={r.is_offer} /> }, { key: "is_active", label: "فعّال", render: (r) => <YesNo v={r.is_active} /> },
    { key: "a", label: "", render: (r) => <span className="flex gap-1"><button className="btn btn-outline btn-sm" onClick={() => open(r)}>تعديل</button><button className="btn btn-ghost btn-sm !text-danger" onClick={() => setDel(r)}><Trash2 size={15} /></button></span> }];
  const setList = (k: "variants" | "extras", i: number, p: any) => setEdit({ ...edit, [k]: edit[k].map((x: any, j: number) => (j === i ? { ...x, ...p } : x)) });
  return (<div><PageHead title="الأطباق والمنتجات (طلباتي)" actions={<button className="btn btn-primary" onClick={() => open()}><Plus size={16} /> طبق</button>} />
    <div className="mb-3"><SearchBox value={q} onChange={(v) => { setQ(v); setPage(1); }} /></div><DataTable cols={cols} rows={rows} loading={loading} /><Pager meta={meta} onChange={setPage} />
    <Modal open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? "تعديل طبق" : "طبق جديد"} size="xl" footer={<><button className="btn btn-ghost" onClick={() => setEdit(null)}>إلغاء</button><button className="btn btn-primary" onClick={save}>حفظ</button></>}>
      {edit && <div className="space-y-5"><FormFields fields={ITEM_FIELDS} value={edit} onChange={setEdit} errors={errs} />
        <div><div className="mb-2 flex items-center justify-between"><h3 className="font-extrabold">الأحجام / الخيارات</h3><button className="btn btn-soft btn-sm" onClick={() => setEdit({ ...edit, variants: [...edit.variants, { label: "", price_syp: "", sale_price_syp: "", unit_label: "", is_default: !edit.variants.length }] })}><Plus size={14} /> حجم</button></div>
          {edit.variants.map((v: any, i: number) => <div key={i} className="mb-2 flex flex-wrap items-center gap-2"><input className="input !w-40" placeholder="الاسم" value={v.label} onChange={(e) => setList("variants", i, { label: e.target.value })} /><input className="input ltr !w-28 text-start" type="number" placeholder="السعر" value={v.price_syp ?? ""} onChange={(e) => setList("variants", i, { price_syp: e.target.value })} /><input className="input ltr !w-28 text-start" type="number" placeholder="سعر العرض" value={v.sale_price_syp ?? ""} onChange={(e) => setList("variants", i, { sale_price_syp: e.target.value })} /><Switch checked={!!v.is_default} onChange={(b) => setEdit({ ...edit, variants: edit.variants.map((x: any, j: number) => ({ ...x, is_default: j === i ? b : false })) })} label="افتراضي" /><button className="text-danger" onClick={() => setEdit({ ...edit, variants: edit.variants.filter((_: any, j: number) => j !== i) })}><Trash2 size={15} /></button></div>)}</div>
        <div><div className="mb-2 flex items-center justify-between"><h3 className="font-extrabold">الإضافات</h3><button className="btn btn-soft btn-sm" onClick={() => setEdit({ ...edit, extras: [...edit.extras, { group_name: "", label: "", price_delta_syp: 0, is_default: false }] })}><Plus size={14} /> إضافة</button></div>
          {edit.extras.map((x: any, i: number) => <div key={i} className="mb-2 flex flex-wrap items-center gap-2"><input className="input !w-36" placeholder="المجموعة" value={x.group_name} onChange={(e) => setList("extras", i, { group_name: e.target.value })} /><input className="input !w-36" placeholder="الخيار" value={x.label} onChange={(e) => setList("extras", i, { label: e.target.value })} /><input className="input ltr !w-28 text-start" type="number" placeholder="فرق السعر" value={x.price_delta_syp ?? 0} onChange={(e) => setList("extras", i, { price_delta_syp: e.target.value })} /><Switch checked={!!x.is_default} onChange={(b) => setList("extras", i, { is_default: b })} label="افتراضي" /><button className="text-danger" onClick={() => setEdit({ ...edit, extras: edit.extras.filter((_: any, j: number) => j !== i) })}><Trash2 size={15} /></button></div>)}</div></div>}
    </Modal>
    <Confirm open={!!del} danger title="حذف الطبق" text={del?.name} onNo={() => setDel(null)} onYes={async () => { try { await api.delete(`/admin/express-items/${del.id}`); toast("تم الحذف", "info"); reload(); } catch (e) { toast(errMsg(e), "err"); } setDel(null); }} /></div>);
}

/* ───────────────────────────── products list ───────────────────────────── */
export function Products() {
  const toast = useToast();
  const [q, setQ] = useState("");
  const [active, setActive] = useState("");
  const [page, setPage] = useState(1);
  const { rows, meta, extra, loading, reload } = useAdminList("/products", { q: q || undefined, active: active || undefined, page });
  const [sel, setSel] = useState<number[]>([]);
  const [target, setTarget] = useState<"phone" | "group">("phone");
  const [del, setDel] = useState<any>(null);
  const { run, busy } = useAction(reload);
  const wa = extra.whatsapp;
  const cols: Col[] = [
    { key: "s", label: "", render: (r) => <input type="checkbox" className="accent-[var(--brand)]" checked={sel.includes(r.id)} onChange={(e) => setSel(e.target.checked ? [...sel, r.id] : sel.filter((x) => x !== r.id))} /> },
    { key: "image", label: "", render: (r) => <Img src={r.image} alt="" className="size-11 rounded-lg object-cover" /> },
    { key: "name", label: "المنتج", render: (r) => <Link href={`/admin/products/${r.id}`} className="line-clamp-2 max-w-64 font-bold hover:text-brand">{r.name}</Link> },
    { key: "vendor_name", label: "المتجر" }, { key: "category_name", label: "التصنيف" }, { key: "price", label: "السعر", render: (r) => <span>{r.price} د.إ<br /><small className="text-muted">{money(r.price_syp)}</small></span> },
    { key: "stock_total", label: "المخزون", render: (r) => <b className={r.stock_total <= 5 ? "text-danger" : ""}>{r.stock_total}</b> }, { key: "is_active", label: "فعّال", render: (r) => <YesNo v={r.is_active} /> },
    { key: "wa", label: "واتساب", render: (r) => r.whatsapp_published_at ? <span className="badge badge-ok">منشور</span> : "—" },
    { key: "a", label: "", render: (r) => <span className="flex gap-1"><Link className="btn btn-outline btn-sm" href={`/admin/products/${r.id}`}>تعديل</Link><button className="btn btn-ghost btn-sm !text-danger" onClick={() => setDel(r)}><Trash2 size={15} /></button></span> },
  ];
  return (<div><PageHead title="المنتجات" actions={<><button className="btn btn-outline" disabled={busy === "ri"} onClick={() => run("ri", () => api.post("/admin/image-search/reindex"), "تمت فهرسة الصور")}>فهرسة البحث بالصورة</button><Link href="/admin/products/new" className="btn btn-primary"><Plus size={16} /> منتج</Link></>} />
    <div className="mb-3 flex flex-wrap items-center gap-2"><SearchBox value={q} onChange={(v) => { setQ(v); setPage(1); }} /><select className="input !min-h-10 !w-auto" value={active} onChange={(e) => { setActive(e.target.value); setPage(1); }}><option value="">الكل</option><option value="1">فعّال</option><option value="0">معطّل</option></select>
      {sel.length > 0 && <span className="flex items-center gap-2 rounded-2xl bg-brand-tint px-3 py-1.5 text-sm font-bold"><MessageCircle size={16} className="text-brand" /> {sel.length} محدد
        <select className="input !min-h-8 !w-auto !py-0 text-xs" value={target} onChange={(e) => setTarget(e.target.value as any)}><option value="phone">لرقم المسؤول</option><option value="group" disabled={!wa?.can_send_to_group}>للمجموعة</option></select>
        <button className="btn btn-primary btn-sm" disabled={busy === "wa" || sel.length > (wa?.bulk_max || 8)} onClick={async () => { const r = await run("wa", () => api.post("/admin/products/whatsapp/bulk-send", { product_ids: sel, target })); if (r) setSel([]); }}>نشر</button></span>}
      {wa && !wa.gateway_ready && <span className="text-xs font-bold text-amber-700">⚠ بوابة واتساب غير متصلة (سيُسجَّل بالصندوق الصادر)</span>}</div>
    <DataTable cols={cols} rows={rows} loading={loading} /><Pager meta={meta} onChange={setPage} />
    <Confirm open={!!del} danger title="حذف المنتج" text={del?.name} onNo={() => setDel(null)} onYes={async () => { try { await api.delete(`/admin/products/${del.id}`); toast("تم الحذف", "info"); reload(); } catch (e) { toast(errMsg(e), "err"); } setDel(null); }} /></div>);
}

/* ───────────────────────────── product editor ───────────────────────────── */
const PF: FieldDef[] = [
  { key: "name", label: "اسم المنتج", required: true, full: true }, { key: "vendor_id", label: "المتجر", type: "select", required: true, optionsFrom: { path: "/vendors", label: "store_name" } },
  { key: "category_id", label: "التصنيف", type: "select", optionsFrom: { path: "/categories", label: "name" } }, { key: "brand_id", label: "البراند", type: "select", optionsFrom: { path: "/brands", label: "name" } },
  { key: "pricing_type", label: "نوع التسعير", type: "select", options: [["product", "منتج (+رسوم المنتج)"], ["accessory", "إكسسوار (+رسوم الإكسسوار)"]], default: "product" },
  { key: "price", label: "السعر (د.إ)", type: "number", required: true }, { key: "sale_price", label: "سعر العرض (د.إ)", type: "number" }, { key: "gender", label: "الفئة", type: "select", options: [["", "—"], ["women", "نسائي"], ["men", "رجالي"], ["kids", "أطفال"], ["unisex", "للجنسين"]] },
  { key: "return_days", label: "مدة الإرجاع (يوم)", type: "number" }, { key: "exchange_days", label: "مدة الاستبدال (يوم)", type: "number" }, { key: "flash_ends_at", label: "نهاية Flash Sale", type: "datetime" }, { key: "video_url", label: "رابط فيديو" },
  { key: "description", label: "الوصف", type: "textarea", full: true }, { key: "keywords", label: "كلمات مفتاحية", full: true },
  { key: "is_active", label: "فعّال", type: "bool", default: true }, { key: "is_featured", label: "مميز", type: "bool" }, { key: "is_flash_sale", label: "Flash Sale", type: "bool" }, { key: "fast_delivery", label: "توصيل سريع", type: "bool" }, { key: "allow_return", label: "يقبل الإرجاع", type: "bool", default: true }, { key: "allow_exchange", label: "يقبل الاستبدال", type: "bool", default: true },
];

const SIZE_PRESETS = ["XS", "S", "M", "L", "XL", "2XL", "3XL", "4XL", "5XL", "6XL", "0-3M", "3-6M", "6-9M", "6-12M", "12-18M", "18-24M", "2-3Y", "قياسي"];

export function ProductEditor({ id }: { id: string }) {
  const router = useRouter();
  const toast = useToast();
  const isNew = id === "new";
  const [p, setP] = useState<any>(isNew ? { is_active: true, pricing_type: "product", allow_return: true, allow_exchange: true, specs: [], size_chart: null } : null);
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [colorEdit, setColorEdit] = useState<any>(null);
  const [wa, setWa] = useState<any>(null);
  const load = () => api.get(`/admin/products/${id}`).then((d) => setP({ ...d, specs: d.specs || [] })).catch((e) => toast(errMsg(e), "err"));
  useEffect(() => { if (!isNew) load(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!p) return <PageLoader />;

  async function save() {
    setSaving(true); setErrs({});
    try {
      const body = { ...p }; delete body.color_catalog;
      const r = isNew ? await api.post("/admin/products", body) : await api.put(`/admin/products/${id}`, body);
      toast("تم الحفظ"); if (isNew) router.replace(`/admin/products/${r.id}`); else setP({ ...r, specs: r.specs || [] });
    } catch (e) { if (e instanceof ApiError) setErrs(Object.fromEntries(Object.entries(e.errors).map(([k, v]) => [k, v[0]]))); toast(errMsg(e), "err"); } finally { setSaving(false); }
  }
  const chart = p.size_chart || { unit: "cm", note: "", columns: [], rows: [] };
  return (
    <div className="space-y-4">
      <PageHead title={isNew ? "منتج جديد" : p.name} sub={isNew ? undefined : `#${p.id} · ${p.price_syp ? money(p.price_syp) : ""}`} actions={<>{!isNew && <button className="btn btn-outline" onClick={async () => { try { setWa(await api.get(`/admin/products/${id}/whatsapp`)); } catch (e) { toast(errMsg(e), "err"); } }}><MessageCircle size={16} /> واتساب</button>}{!isNew && <Link href={`/product/${p.id}`} target="_blank" className="btn btn-outline">عرض بالمتجر</Link>}<button className="btn btn-primary" disabled={saving} onClick={save}>{saving ? "…" : "حفظ"}</button></>} />
      <section className="card card-pad"><FormFields fields={PF} value={p} onChange={setP} errors={errs} /></section>
      <section className="card card-pad space-y-2"><div className="flex items-center justify-between"><h2 className="font-extrabold">المواصفات</h2><button className="btn btn-soft btn-sm" onClick={() => setP({ ...p, specs: [...p.specs, { label: "", value: "" }] })}><Plus size={14} /> سطر</button></div>
        {p.specs.map((s: any, i: number) => <div key={i} className="flex gap-2"><input className="input !w-40" placeholder="الخاصية" value={s.label} onChange={(e) => setP({ ...p, specs: p.specs.map((x: any, j: number) => j === i ? { ...x, label: e.target.value } : x) })} /><input className="input" placeholder="القيمة" value={s.value} onChange={(e) => setP({ ...p, specs: p.specs.map((x: any, j: number) => j === i ? { ...x, value: e.target.value } : x) })} /><button className="text-danger" onClick={() => setP({ ...p, specs: p.specs.filter((_: any, j: number) => j !== i) })}><Trash2 size={15} /></button></div>)}</section>
      <section className="card card-pad space-y-2"><div className="flex items-center justify-between"><h2 className="font-extrabold">جدول المقاسات</h2><span className="flex gap-1"><button className="btn btn-soft btn-sm" onClick={() => setP({ ...p, size_chart: { ...chart, columns: [...chart.columns, `عمود ${chart.columns.length + 1}`], rows: chart.rows.map((r: string[]) => [...r, ""]) } })}>+ عمود</button><button className="btn btn-soft btn-sm" onClick={() => setP({ ...p, size_chart: { ...chart, rows: [...chart.rows, chart.columns.map(() => "")] } })}>+ صف</button></span></div>
        {chart.columns.length > 0 && <div className="overflow-x-auto"><table className="tbl"><thead><tr>{chart.columns.map((c: string, i: number) => <th key={i}><input className="input !min-h-8 !py-0" value={c} onChange={(e) => setP({ ...p, size_chart: { ...chart, columns: chart.columns.map((x: string, j: number) => j === i ? e.target.value : x) } })} /></th>)}<th /></tr></thead><tbody>{chart.rows.map((r: string[], ri: number) => <tr key={ri}>{r.map((c, ci) => <td key={ci}><input className="input !min-h-8 !py-0" value={c} onChange={(e) => setP({ ...p, size_chart: { ...chart, rows: chart.rows.map((x: string[], a: number) => a === ri ? x.map((y, b) => b === ci ? e.target.value : y) : x) } })} /></td>)}<td><button className="text-danger" onClick={() => setP({ ...p, size_chart: { ...chart, rows: chart.rows.filter((_: any, a: number) => a !== ri) } })}><Trash2 size={14} /></button></td></tr>)}</tbody></table></div>}</section>

      {!isNew && <section className="card card-pad space-y-3"><div className="flex items-center justify-between"><h2 className="font-extrabold">الألوان والمقاسات والمخزون</h2><button className="btn btn-soft btn-sm" onClick={() => setColorEdit({ name: "", key: "", original_key: "", hex: "#000000", sizes: [{ size_name: "", price: p.price, stock_qty: 10 }], images: [], delete_images: [], existing: [] })}><Plus size={14} /> لون</button></div>
        {!p.color_catalog.length ? <p className="text-sm text-muted">لا ألوان بعد — أضيفي لوناً بصوره ومقاساته.</p> : <div className="grid gap-3 md:grid-cols-2">{p.color_catalog.map((c: any) => <div key={c.key} className="rounded-2xl bg-brand-tint p-3"><div className="flex items-center gap-2"><span className="size-5 rounded-full ring-1 ring-black/10" style={{ background: c.hex || "#ccc" }} /><b>{c.name}</b><span className="ms-auto flex gap-1"><button className="btn btn-outline btn-sm" onClick={() => setColorEdit({ name: c.name, key: c.key, original_key: c.key, hex: c.hex || "#000000", sizes: c.sizes.map((s: any) => ({ id: s.id, size_name: s.size_name, size_key: s.size_key, sku: s.sku, price: s.price, stock_qty: s.stock_qty })), images: [], delete_images: [], existing: c.images })}>تعديل</button><button className="btn btn-ghost btn-sm !text-danger" onClick={async () => { if (confirm(`حذف لون ${c.name}؟`)) { await api.delete(`/admin/products/${id}/colors`, { key: c.key }); load(); } }}><Trash2 size={14} /></button></span></div>
          <div className="mt-2 flex gap-1.5">{c.images.slice(0, 4).map((im: any) => <Img key={im.id} src={im.url} alt="" className="size-12 rounded-lg object-cover" />)}</div>
          <p className="mt-2 text-xs text-muted">{c.sizes.map((s: any) => `${s.size_name} (${s.stock_qty})`).join(" · ")}</p></div>)}</div>}</section>}

      <Modal open={!!colorEdit} onClose={() => setColorEdit(null)} title={colorEdit?.original_key ? "تعديل لون" : "لون جديد"} size="xl" footer={<><button className="btn btn-ghost" onClick={() => setColorEdit(null)}>إلغاء</button><button className="btn btn-primary" onClick={async () => {
        try { const ce = colorEdit; const sizes = [...ce.sizes.filter((s: any) => s.size_name.trim() || s.id), ...(ce.removed || []).map((s: any) => ({ id: s.id, _delete: true }))];
          await api.post(`/admin/products/${id}/colors`, toForm({ name: ce.name, key: ce.key, original_key: ce.original_key, hex: ce.hex, sizes: JSON.stringify(sizes), delete_images: JSON.stringify(ce.delete_images), images: ce.images }));
          toast("تم حفظ اللون"); setColorEdit(null); load(); } catch (e) { toast(errMsg(e), "err"); } }}>حفظ اللون</button></>}>
        {colorEdit && <div className="space-y-4"><div className="grid gap-3 sm:grid-cols-3"><Field label="اسم اللون *"><input className="input" value={colorEdit.name} onChange={(e) => setColorEdit({ ...colorEdit, name: e.target.value })} /></Field><Field label="Key (اختياري)"><input className="input ltr text-start" value={colorEdit.key} onChange={(e) => setColorEdit({ ...colorEdit, key: e.target.value })} /></Field><Field label="اللون"><input type="color" className="input !p-1" value={colorEdit.hex} onChange={(e) => setColorEdit({ ...colorEdit, hex: e.target.value })} /></Field></div>
          <div><p className="label">الصور الحالية (انقري للحذف)</p><div className="flex flex-wrap gap-2">{colorEdit.existing.map((im: any) => { const gone = colorEdit.delete_images.includes(im.id); return <button key={im.id} onClick={() => setColorEdit({ ...colorEdit, delete_images: gone ? colorEdit.delete_images.filter((x: number) => x !== im.id) : [...colorEdit.delete_images, im.id] })} className={cx("relative overflow-hidden rounded-xl", gone && "opacity-30 ring-2 ring-red-500")}><Img src={im.url} alt="" className="size-16 object-cover" /></button>; })}</div><input type="file" multiple accept="image/*" className="input mt-2" onChange={(e) => setColorEdit({ ...colorEdit, images: Array.from(e.target.files || []) })} /></div>
          <div className="space-y-2"><p className="text-xs text-muted">لكل لون مقاساته وأسعاره ومخزونه المستقل — أضيفي فقط المقاسات المتوفرة لهذا اللون، وغيّري السعر لكل مقاس.</p>
            <div className="flex flex-wrap gap-1.5">{SIZE_PRESETS.map((n) => { const has = colorEdit.sizes.some((x: any) => x.size_name.toUpperCase() === n.toUpperCase()); return <button key={n} type="button" disabled={has} className={cx("chip !min-h-8 !px-3 text-xs", has && "chip-on opacity-60")} onClick={() => setColorEdit({ ...colorEdit, sizes: [...colorEdit.sizes.filter((x: any) => x.size_name.trim() || x.id), { size_name: n, price: colorEdit.sizes[0]?.price ?? p.price, stock_qty: 10 }] })}>{has ? "✓ " : "+ "}{n}</button>; })}</div></div>
          <div><div className="mb-1 flex items-center justify-between"><p className="label !mb-0">المقاسات</p><button className="btn btn-soft btn-sm" onClick={() => setColorEdit({ ...colorEdit, sizes: [...colorEdit.sizes, { size_name: "", price: p.price, stock_qty: 10 }] })}>+ مقاس</button></div>
            {colorEdit.sizes.map((s: any, i: number) => <div key={i} className="mb-2 flex flex-wrap items-center gap-2"><input className="input !w-24" placeholder="المقاس" value={s.size_name} onChange={(e) => setColorEdit({ ...colorEdit, sizes: colorEdit.sizes.map((x: any, j: number) => j === i ? { ...x, size_name: e.target.value } : x) })} /><input className="input ltr !w-24 text-start" type="number" placeholder="السعر د.إ" value={s.price} onChange={(e) => setColorEdit({ ...colorEdit, sizes: colorEdit.sizes.map((x: any, j: number) => j === i ? { ...x, price: e.target.value } : x) })} /><input className="input ltr !w-24 text-start" type="number" placeholder="المخزون" value={s.stock_qty} onChange={(e) => setColorEdit({ ...colorEdit, sizes: colorEdit.sizes.map((x: any, j: number) => j === i ? { ...x, stock_qty: e.target.value } : x) })} /><input className="input ltr !w-40 text-start" placeholder="SKU (تلقائي)" value={s.sku || ""} onChange={(e) => setColorEdit({ ...colorEdit, sizes: colorEdit.sizes.map((x: any, j: number) => j === i ? { ...x, sku: e.target.value } : x) })} />
              <button className="text-danger" onClick={() => setColorEdit({ ...colorEdit, sizes: colorEdit.sizes.filter((_: any, j: number) => j !== i), removed: s.id ? [...(colorEdit.removed || []), s] : colorEdit.removed })}><Trash2 size={15} /></button></div>)}</div></div>}
      </Modal>

      <Modal open={!!wa} onClose={() => setWa(null)} title="نشر على واتساب" size="lg" footer={<><button className="btn btn-ghost" onClick={() => setWa(null)}>إغلاق</button>{wa?.share_url && <a className="btn btn-outline" target="_blank" rel="noreferrer" href={wa.share_url}>فتح wa.me</a>}<button className="btn btn-outline" onClick={async () => { try { const r = await api.post(`/admin/products/${id}/whatsapp/send`, { target: "phone" }); toast(r.message); } catch (e) { toast(errMsg(e), "err"); } }}>إرسال لرقم المسؤول</button><button className="btn btn-primary" disabled={!wa?.can_send_to_group} onClick={async () => { try { const r = await api.post(`/admin/products/${id}/whatsapp/send`, { target: "group" }); toast(r.message); } catch (e) { toast(errMsg(e), "err"); } }}>إرسال للمجموعة</button></>}>
        {wa && <div className="space-y-2 text-sm"><p className="text-muted">{wa.gateway_ready ? "✓ البوابة متصلة" : "⚠ البوابة غير متصلة — الرسالة تُسجَّل في الصندوق الصادر أو استخدمي wa.me"}{wa.group && ` · المجموعة: ${wa.group.name}`}</p><pre className="max-h-80 overflow-auto whitespace-pre-wrap rounded-2xl bg-brand-tint p-3 leading-relaxed">{wa.message}</pre></div>}
      </Modal>
    </div>
  );
}
