"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Pencil, Plus, Search, Trash2 } from "lucide-react";
import { api, ApiError, errMsg, toForm } from "@/lib/api";
import { cx } from "@/lib/format";
import { useToast } from "@/components/providers";
import { EmptyState, Field, Img, Modal, Pagination, Skeleton, Spinner, Switch, useDebounced } from "@/components/ui";

/* ───────────────────────────── data hook ───────────────────────────── */
export function useAdminList<T = any>(path: string, params: Record<string, any> = {}, opts: { key?: string } = {}) {
  const [rows, setRows] = useState<T[] | null>(null);
  const [meta, setMeta] = useState<any>(null);
  const [extra, setExtra] = useState<any>({});
  const [err, setErr] = useState("");
  const sig = JSON.stringify(params);
  const load = useCallback(async () => {
    try {
      const d = await api.get(`/admin${path}`, JSON.parse(sig));
      const list = Array.isArray(d) ? d : d[opts.key || "data"] || [];
      setRows(list); setMeta(d.meta || null); setExtra(d); setErr("");
    } catch (e) { setErr(errMsg(e)); setRows([]); }
  }, [path, sig, opts.key]);
  useEffect(() => { setRows(null); load(); }, [load]);
  return { rows, meta, extra, err, reload: load, loading: rows === null };
}

/* ───────────────────────────── layout pieces ───────────────────────────── */
export function PageHead({ title, sub, actions }: { title: string; sub?: string; actions?: React.ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
      <div><h1 className="text-xl font-extrabold sm:text-2xl">{title}</h1>{sub && <p className="text-sm text-muted">{sub}</p>}</div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function SearchBox({ value, onChange, placeholder = "بحث…" }: { value: string; onChange: (v: string) => void; placeholder?: string }) {
  return (
    <div className="relative w-full max-w-xs"><Search size={15} className="absolute start-3 top-1/2 -translate-y-1/2 text-muted" />
      <input className="input !min-h-10 !ps-9" type="search" placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)} /></div>
  );
}

export type Col<T = any> = { key: string; label: string; render?: (r: T) => React.ReactNode; className?: string };

export function DataTable<T extends { id?: any }>({ cols, rows, loading, onRow, empty = "لا توجد بيانات", rowKey }: {
  cols: Col<T>[]; rows: T[] | null; loading?: boolean; onRow?: (r: T) => void; empty?: string; rowKey?: (r: T, i: number) => any;
}) {
  if (loading || !rows) return <div className="card space-y-2 p-4">{[1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-9" />)}</div>;
  if (!rows.length) return <div className="card"><EmptyState icon="📭" title={empty} /></div>;
  return (
    <div className="card overflow-x-auto">
      <table className="tbl">
        <thead><tr>{cols.map((c) => <th key={c.key} className={c.className}>{c.label}</th>)}</tr></thead>
        <tbody>{rows.map((r, i) => (
          <tr key={rowKey ? rowKey(r, i) : (r.id ?? i)} className={onRow ? "cursor-pointer" : undefined} onClick={onRow ? () => onRow(r) : undefined}>
            {cols.map((c) => <td key={c.key} className={c.className}>{c.render ? c.render(r) : (r as any)[c.key] ?? "—"}</td>)}</tr>))}</tbody>
      </table>
    </div>
  );
}

const TONES: Record<string, string> = {
  pending: "badge-warn", under_review: "badge-info", quoted: "badge-warn", customer_approved: "badge-info", paid: "badge-ok", purchasing: "badge-brand",
  purchased: "badge-ok", received: "badge-ok", preparing: "badge-info", shipped: "badge-brand", out_for_delivery: "badge-brand", delivered: "badge-ok",
  completed: "badge-ok", approved: "badge-ok", active: "badge-ok", confirmed: "badge-ok", refunded: "badge-ok", accepted: "badge-info", shopping: "badge-brand",
  failed_delivery: "badge-bad", returned: "badge-bad", cancelled: "badge-bad", rejected: "badge-bad", hidden: "badge-mute", failed: "badge-bad", open: "badge-info",
  submitted: "badge-warn", sent: "badge-ok", queued: "badge-warn", closed: "badge-mute",
};
export const Status = ({ k, label }: { k?: string | null; label?: string | null }) => <span className={cx("badge", TONES[k || ""] || "badge-mute")}>{label || k || "—"}</span>;
export const YesNo = ({ v }: { v: any }) => <span className={cx("badge", v ? "badge-ok" : "badge-mute")}>{v ? "نعم" : "لا"}</span>;

export function Pager({ meta, onChange }: { meta: any; onChange: (p: number) => void }) {
  if (!meta || meta.last_page <= 1) return null;
  return <Pagination page={meta.current_page} last={meta.last_page} onChange={onChange} />;
}

export function Confirm({ open, title, text, onYes, onNo, danger }: { open: boolean; title: string; text?: string; onYes: () => void; onNo: () => void; danger?: boolean }) {
  return (
    <Modal open={open} onClose={onNo} title={title} size="sm" footer={<><button className="btn btn-ghost" onClick={onNo}>تراجع</button><button className={cx("btn", danger ? "btn-danger" : "btn-primary")} onClick={onYes}>تأكيد</button></>}>
      <p className="text-sm text-muted">{text}</p>
    </Modal>
  );
}

export const money = (n: any) => `${Number(n || 0).toLocaleString("en-US")} ل.س`;
export const num = (n: any) => Number(n || 0).toLocaleString("en-US");
export const dt = (s?: string | null) => (s ? new Date(s).toLocaleString("ar-SY", { dateStyle: "short", timeStyle: "short" }) : "—");

/* ───────────────────────────── image upload field ───────────────────────────── */
export function ImageField({ value, onChange, folder = "uploads" }: { value?: string | null; onChange: (path: string) => void; folder?: string }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const show = value && (value.startsWith("http") || value.startsWith("/")) ? value : value ? `/storage/${value}` : null;
  async function pick(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0]; if (!f) return;
    setBusy(true);
    try { const r = await api.post("/admin/upload", toForm({ file: f, folder })); onChange(r.path); } catch (er) { toast(errMsg(er), "err"); } finally { setBusy(false); }
  }
  return (
    <div className="flex items-center gap-3">
      <div className="grid size-16 shrink-0 place-items-center overflow-hidden rounded-xl bg-brand-tint ring-1 ring-line">{busy ? <Spinner /> : show ? <Img src={show} alt="" className="size-full object-cover" /> : <span className="text-xl">🖼️</span>}</div>
      <div className="min-w-0 flex-1 space-y-1"><input type="file" accept="image/*" className="input !min-h-9 !py-1.5 text-xs" onChange={pick} />
        <input className="input ltr !min-h-8 !py-1 text-start text-xs" placeholder="أو الصقي مسار/رابط الصورة" value={value || ""} onChange={(e) => onChange(e.target.value)} /></div>
    </div>
  );
}

/* ───────────────────────────── generic CRUD ───────────────────────────── */
export type FieldDef = {
  key: string; label: string; type?: "text" | "number" | "textarea" | "select" | "bool" | "datetime" | "image" | "password";
  options?: [string | number, string][]; required?: boolean; hint?: string; full?: boolean; default?: any; optionsFrom?: { path: string; value?: string; label: string };
};

function toLocalInput(s?: string | null) { if (!s) return ""; const d = new Date(s); return Number.isNaN(+d) ? "" : new Date(+d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); }

export function FormFields({ fields, value, onChange, errors }: { fields: FieldDef[]; value: any; onChange: (v: any) => void; errors?: Record<string, string> }) {
  const [remote, setRemote] = useState<Record<string, [string | number, string][]>>({});
  useEffect(() => {
    fields.filter((f) => f.optionsFrom).forEach(async (f) => {
      try {
        const d = await api.get(`/admin${f.optionsFrom!.path}`, { per_page: 200 });
        const list = Array.isArray(d) ? d : d.data || [];
        setRemote((r) => ({ ...r, [f.key]: [["", "— بدون —"], ...list.map((x: any) => [x[f.optionsFrom!.value || "id"], x[f.optionsFrom!.label]] as [any, string])] }));
      } catch { /* ignore */ }
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (k: string, v: any) => onChange({ ...value, [k]: v });
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {fields.map((f) => {
        const v = value[f.key] ?? "";
        const opts = f.options || remote[f.key] || [];
        let control: React.ReactNode;
        switch (f.type) {
          case "textarea": control = <textarea className="input" rows={3} value={v} onChange={(e) => set(f.key, e.target.value)} />; break;
          case "number": control = <input className="input ltr text-start" type="number" step="any" value={v} onChange={(e) => set(f.key, e.target.value)} />; break;
          case "password": control = <input className="input ltr text-start" type="password" autoComplete="new-password" value={v} onChange={(e) => set(f.key, e.target.value)} />; break;
          case "datetime": control = <input className="input ltr text-start" type="datetime-local" value={toLocalInput(v)} onChange={(e) => set(f.key, e.target.value ? new Date(e.target.value).toISOString() : "")} />; break;
          case "select": control = <select className="input" value={v ?? ""} onChange={(e) => set(f.key, e.target.value)}>{opts.map(([o, l]) => <option key={String(o)} value={o}>{l}</option>)}</select>; break;
          case "bool": control = <Switch checked={!!value[f.key]} onChange={(b) => set(f.key, b)} label={f.label} />; break;
          case "image": control = <ImageField value={v} onChange={(p) => set(f.key, p)} folder="admin" />; break;
          default: control = <input className="input" value={v} onChange={(e) => set(f.key, e.target.value)} />;
        }
        return f.type === "bool"
          ? <div key={f.key} className={cx("flex items-center", f.full && "sm:col-span-2")}>{control}</div>
          : <Field key={f.key} label={f.label + (f.required ? " *" : "")} hint={f.hint} error={errors?.[f.key]} className={cx((f.full || f.type === "textarea" || f.type === "image") && "sm:col-span-2")}>{control}</Field>;
      })}
    </div>
  );
}

export function ResourceManager({ title, sub, path, cols, fields, searchable = true, canCreate = true, canDelete = true, filters, perPage }: {
  title: string; sub?: string; path: string; cols: Col[]; fields: FieldDef[]; searchable?: boolean; canCreate?: boolean; canDelete?: boolean;
  filters?: { key: string; label: string; options: [string, string][] }[]; perPage?: number;
}) {
  const toast = useToast();
  const [q, setQ] = useState("");
  const dq = useDebounced(q, 300);
  const [page, setPage] = useState(1);
  const [f, setF] = useState<Record<string, string>>({});
  const { rows, meta, loading, reload } = useAdminList(path, { q: dq || undefined, page, per_page: perPage, ...f });
  const [edit, setEdit] = useState<any | null>(null);
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [del, setDel] = useState<any | null>(null);
  useEffect(() => setPage(1), [dq, f]);

  const blank = useMemo(() => Object.fromEntries(fields.map((x) => [x.key, x.default ?? (x.type === "bool" ? false : "")])), [fields]);
  async function save() {
    setSaving(true); setErrs({});
    try {
      const body = { ...edit };
      if (edit.id) await api.put(`/admin${path}/${edit.id}`, body); else await api.post(`/admin${path}`, body);
      toast("تم الحفظ"); setEdit(null); reload();
    } catch (e) { if (e instanceof ApiError) setErrs(Object.fromEntries(Object.entries(e.errors).map(([k, v]) => [k, v[0]]))); toast(errMsg(e), "err"); } finally { setSaving(false); }
  }
  async function remove() {
    try { await api.delete(`/admin${path}/${del.id}`); toast("تم الحذف", "info"); setDel(null); reload(); } catch (e) { toast(errMsg(e), "err"); setDel(null); }
  }
  const allCols: Col[] = [...cols, { key: "_a", label: "", className: "w-24", render: (r) => (
    <span className="flex gap-1" onClick={(e) => e.stopPropagation()}>
      <button className="btn btn-ghost btn-sm !px-2" aria-label="تعديل" onClick={() => { setErrs({}); setEdit({ ...blank, ...Object.fromEntries(fields.map((x) => [x.key, r[x.key] ?? blank[x.key]])), id: r.id }); }}><Pencil size={15} /></button>
      {canDelete && <button className="btn btn-ghost btn-sm !px-2 !text-danger" aria-label="حذف" onClick={() => setDel(r)}><Trash2 size={15} /></button>}</span>) }];

  return (
    <div>
      <PageHead title={title} sub={sub} actions={canCreate && <button className="btn btn-primary" onClick={() => { setErrs({}); setEdit({ ...blank }); }}><Plus size={16} /> إضافة</button>} />
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {searchable && <SearchBox value={q} onChange={setQ} />}
        {filters?.map((fl) => <select key={fl.key} className="input !min-h-10 !w-auto" value={f[fl.key] || ""} onChange={(e) => setF({ ...f, [fl.key]: e.target.value })}><option value="">{fl.label}</option>{fl.options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>)}
      </div>
      <DataTable cols={allCols} rows={rows} loading={loading} />
      <Pager meta={meta} onChange={setPage} />
      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? `تعديل ${title}` : `إضافة ${title}`} size="lg" footer={<><button className="btn btn-ghost" onClick={() => setEdit(null)}>إلغاء</button><button className="btn btn-primary" disabled={saving} onClick={save}>{saving ? "…" : "حفظ"}</button></>}>
        {edit && <FormFields fields={fields} value={edit} onChange={setEdit} errors={errs} />}
      </Modal>
      <Confirm open={!!del} danger title="تأكيد الحذف" text="سيتم حذف السجل نهائياً. هل أنت متأكدة؟" onYes={remove} onNo={() => setDel(null)} />
    </div>
  );
}

/** Small helper for action buttons that call an endpoint then reload. */
export function useAction(after?: () => void) {
  const toast = useToast();
  const [busy, setBusy] = useState("");
  return {
    busy,
    run: async (key: string, fn: () => Promise<any>, ok?: string) => {
      setBusy(key);
      try { const r = await fn(); toast(ok || r?.message || "تم", "ok"); after?.(); return r; } catch (e) { toast(errMsg(e), "err"); } finally { setBusy(""); }
    },
  };
}
