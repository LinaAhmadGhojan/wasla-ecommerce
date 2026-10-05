"use client";

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import { Briefcase, Home, MapPin } from "lucide-react";
import { Field } from "@/components/ui";
import { cx } from "@/lib/format";

const MapPicker = dynamic(() => import("./MapPicker").then((m) => m.MapPicker), { ssr: false, loading: () => <div className="skeleton h-[280px]" /> });

export type AddressData = {
  id?: number | null; label: string; label_type: "home" | "work" | "other"; recipient_name: string; phone: string; country: string; city: string;
  state: string; postal_code: string; street_address: string; courier_notes: string; latitude: number | null; longitude: number | null; is_default: boolean;
};
const TYPES = [{ v: "home", l: "البيت", I: Home }, { v: "work", l: "العمل", I: Briefcase }, { v: "other", l: "عنوان آخر", I: MapPin }] as const;
export const blankAddress = (): AddressData => ({ id: null, label: "البيت", label_type: "home", recipient_name: "", phone: "", country: "سوريا", city: "", state: "", postal_code: "-", street_address: "", courier_notes: "", latitude: null, longitude: null, is_default: false });

export function AddressForm({ initial, onSubmit, onCancel, saving, error, submitLabel = "حفظ العنوان", showCancel = true, title }: {
  initial?: Partial<AddressData> | null; onSubmit: (a: AddressData) => void; onCancel?: () => void; saving?: boolean; error?: string; submitLabel?: string; showCancel?: boolean; title?: string;
}) {
  const [f, setF] = useState<AddressData>({ ...blankAddress(), ...(initial || {}) } as AddressData);
  const [touched, setTouched] = useState(false);
  useEffect(() => setF({ ...blankAddress(), ...(initial || {}) } as AddressData), [initial]);
  const set = <K extends keyof AddressData>(k: K, v: AddressData[K]) => setF((s) => ({ ...s, [k]: v }));
  const missingPin = touched && (f.latitude == null || f.longitude == null);
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); setTouched(true); if (f.latitude == null || f.longitude == null) return; onSubmit(f); }}>
      {title && <h2 className="text-lg font-extrabold">{title}</h2>}
      <div className="flex flex-wrap gap-2">
        {TYPES.map(({ v, l, I }) => (
          <button type="button" key={v} onClick={() => { set("label_type", v); if (!f.label || ["البيت", "العمل", "عنوان آخر"].includes(f.label)) set("label", l); }} className={cx("chip", f.label_type === v && "chip-on")}><I size={14} /> {l}</button>
        ))}
      </div>
      <Field label="اسم مخصص (اختياري)"><input className="input" value={f.label} onChange={(e) => set("label", e.target.value)} placeholder="البيت" /></Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="اسم المستلم"><input className="input" required autoComplete="name" value={f.recipient_name} onChange={(e) => set("recipient_name", e.target.value)} /></Field>
        <Field label="هاتف التواصل"><input className="input ltr text-start" required inputMode="tel" autoComplete="tel" value={f.phone} onChange={(e) => set("phone", e.target.value)} /></Field>
        <Field label="المدينة"><input className="input" required placeholder="دمشق، حلب، اللاذقية…" value={f.city} onChange={(e) => set("city", e.target.value)} /></Field>
        <Field label="المنطقة / الحي"><input className="input" placeholder="اختياري" value={f.state || ""} onChange={(e) => set("state", e.target.value)} /></Field>
      </div>
      <Field label="العنوان التفصيلي"><textarea className="textarea !min-h-20" required rows={2} placeholder="الشارع، البناء، الطابق، الشقة…" value={f.street_address} onChange={(e) => set("street_address", e.target.value)} /></Field>
      <Field label="ملاحظات للمندوب"><textarea className="textarea !min-h-16" rows={2} placeholder="مثال: الباب الأزرق، اتصل قبل الوصول، لا جرس…" value={f.courier_notes || ""} onChange={(e) => set("courier_notes", e.target.value)} /></Field>
      <div>
        <h3 className="mb-2 text-sm font-extrabold">تحديد الموقع على الخريطة</h3>
        <MapPicker latitude={f.latitude} longitude={f.longitude} onChange={(la, lo) => setF((s) => ({ ...s, latitude: la, longitude: lo }))} />
        {missingPin && <p className="field-error">حدّدي موقع التوصيل على الخريطة.</p>}
      </div>
      <label className="flex cursor-pointer items-center gap-2.5 text-sm font-bold"><input type="checkbox" className="size-4 accent-[var(--brand)]" checked={f.is_default} onChange={(e) => set("is_default", e.target.checked)} /> جعله العنوان الافتراضي</label>
      <div className="flex flex-wrap gap-2">
        <button className="btn btn-primary btn-lg" disabled={saving}>{saving ? "جاري الحفظ…" : submitLabel}</button>
        {showCancel && <button type="button" className="btn btn-ghost btn-lg" onClick={onCancel}>إلغاء</button>}
      </div>
      {error && <p role="alert" className="rounded-xl bg-red-50 px-3.5 py-2.5 text-sm font-bold text-danger">{error}</p>}
    </form>
  );
}
