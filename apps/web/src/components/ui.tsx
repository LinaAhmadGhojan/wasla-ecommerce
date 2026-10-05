"use client";

import { useEffect, useRef, useState } from "react";
import { Check, ChevronLeft, ChevronRight, Loader2, Minus, Plus, Star, X } from "lucide-react";
import { cx } from "@/lib/format";

export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={cx("size-5 animate-spin text-brand", className)} aria-label="جاري التحميل" />;
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cx("skeleton", className)} aria-hidden />;
}

export function PageLoader({ text = "جاري التحميل…" }: { text?: string }) {
  return (
    <div className="flex min-h-[40vh] flex-col items-center justify-center gap-3 text-sm font-bold text-muted">
      <Spinner className="size-8" />
      {text}
    </div>
  );
}

export function EmptyState({ icon, title, text, action }: { icon?: React.ReactNode; title: string; text?: string; action?: React.ReactNode }) {
  return (
    <div className="card flex flex-col items-center gap-2 px-6 py-12 text-center">
      <div className="grid size-16 place-items-center rounded-full bg-brand-soft text-3xl">{icon ?? "🛍️"}</div>
      <h3 className="mt-1 text-lg font-extrabold">{title}</h3>
      {text && <p className="max-w-md text-sm text-muted">{text}</p>}
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}

export function Stars({ value, size = 14, className }: { value: number; size?: number; className?: string }) {
  const v = Math.round(Number(value) || 0);
  return (
    <span className={cx("inline-flex items-center gap-0.5 text-amber-500", className)} aria-label={`${v} من 5`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Star key={n} width={size} height={size} className={n <= v ? "fill-current" : "fill-transparent opacity-40"} strokeWidth={1.8} />
      ))}
    </span>
  );
}

export function RatingInput({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  return (
    <div className="flex gap-1" role="radiogroup" aria-label="التقييم">
      {[1, 2, 3, 4, 5].map((n) => (
        <button key={n} type="button" role="radio" aria-checked={value === n} onClick={() => onChange(n)} className="text-amber-500 transition hover:scale-110">
          <Star className={cx("size-8", n <= value ? "fill-current" : "fill-transparent opacity-40")} strokeWidth={1.6} />
        </button>
      ))}
    </div>
  );
}

export function QtyStepper({ value, onChange, min = 1, max = 99, disabled }: { value: number; onChange: (n: number) => void; min?: number; max?: number; disabled?: boolean }) {
  return (
    <div className="inline-flex items-center overflow-hidden rounded-xl border border-line bg-white" dir="ltr">
      <button type="button" aria-label="إنقاص" disabled={disabled || value <= min} onClick={() => onChange(value - 1)} className="grid size-9 place-items-center text-brand hover:bg-brand-soft disabled:opacity-30">
        <Minus size={16} />
      </button>
      <span className="min-w-9 text-center text-sm font-extrabold tabular-nums">{value}</span>
      <button type="button" aria-label="زيادة" disabled={disabled || value >= max} onClick={() => onChange(value + 1)} className="grid size-9 place-items-center text-brand hover:bg-brand-soft disabled:opacity-30">
        <Plus size={16} />
      </button>
    </div>
  );
}

export function Field({ label, error, hint, children, className }: { label?: string; error?: string; hint?: string; children: React.ReactNode; className?: string }) {
  return (
    <label className={cx("block", className)}>
      {label && <span className="label">{label}</span>}
      {children}
      {hint && !error && <span className="mt-1 block text-xs text-muted">{hint}</span>}
      {error && <span className="field-error block">{error}</span>}
    </label>
  );
}

export function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label?: string }) {
  return (
    <label className="inline-flex cursor-pointer items-center gap-2.5 text-sm font-bold">
      <button type="button" role="switch" aria-checked={checked} onClick={() => onChange(!checked)}
        className={cx("relative h-6 w-11 rounded-full transition", checked ? "bg-brand" : "bg-slate-300")}>
        <span className={cx("absolute top-0.5 size-5 rounded-full bg-white shadow transition-all", checked ? "start-[1.4rem]" : "start-0.5")} />
      </button>
      {label}
    </label>
  );
}

export function Modal({ open, onClose, title, children, footer, size = "md" }: {
  open: boolean; onClose: () => void; title?: string; children: React.ReactNode; footer?: React.ReactNode; size?: "sm" | "md" | "lg" | "xl";
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", onKey); document.body.style.overflow = prev; };
  }, [open, onClose]);
  if (!open) return null;
  const w = { sm: "max-w-sm", md: "max-w-lg", lg: "max-w-2xl", xl: "max-w-4xl" }[size];
  return (
    <div className="fixed inset-0 z-[110] flex items-end justify-center bg-slate-900/50 p-0 backdrop-blur-[2px] sm:items-center sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label={title} className={cx("animate-pop flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-3xl bg-card shadow-pop sm:rounded-3xl", w)}>
        <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-3.5">
          <h3 className="text-base font-extrabold">{title}</h3>
          <button onClick={onClose} aria-label="إغلاق" className="grid size-8 place-items-center rounded-full text-muted hover:bg-brand-soft"><X size={18} /></button>
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {footer && <div className="flex flex-wrap justify-end gap-2 border-t border-line bg-brand-tint px-5 py-3">{footer}</div>}
      </div>
    </div>
  );
}

export function Pagination({ page, last, onChange }: { page: number; last: number; onChange: (p: number) => void }) {
  if (last <= 1) return null;
  const pages: (number | "…")[] = [];
  for (let p = 1; p <= last; p++) if (p === 1 || p === last || Math.abs(p - page) <= 1) pages.push(p); else if (pages[pages.length - 1] !== "…") pages.push("…");
  return (
    <nav className="mt-6 flex items-center justify-center gap-1.5" aria-label="التنقل بين الصفحات">
      <button className="btn btn-outline btn-sm" disabled={page <= 1} onClick={() => onChange(page - 1)}><ChevronRight size={16} /> السابق</button>
      {pages.map((p, i) => p === "…" ? <span key={`gap-${i}`} className="px-1 text-muted">…</span> : (
        <button key={p} onClick={() => onChange(p)} aria-current={p === page ? "page" : undefined}
          className={cx("grid size-8 place-items-center rounded-lg text-sm font-bold", p === page ? "bg-brand text-white" : "hover:bg-brand-soft")}>{p}</button>
      ))}
      <button className="btn btn-outline btn-sm" disabled={page >= last} onClick={() => onChange(page + 1)}>التالي <ChevronLeft size={16} /></button>
    </nav>
  );
}

/** Horizontal progress stepper used by order tracking / returns / refunds. */
export function Stepper({ steps, compact }: { steps: { key: string; label: string; done: boolean; current: boolean; at?: string | null }[]; compact?: boolean }) {
  return (
    <ol className={cx("flex w-full", compact ? "gap-0" : "gap-1")}>
      {steps.map((s, i) => (
        <li key={s.key} className="relative flex flex-1 flex-col items-center text-center">
          {i > 0 && <span className={cx("absolute start-1/2 top-3.5 -z-0 h-0.5 w-full -translate-x-0", s.done || s.current ? "bg-brand" : "bg-line")} style={{ insetInlineStart: "50%" }} />}
          <span className={cx("relative z-10 grid size-7 place-items-center rounded-full border-2 text-xs font-extrabold transition",
            s.done ? "border-brand bg-brand text-white" : s.current ? "border-brand bg-white text-brand ring-4 ring-brand/15" : "border-line bg-white text-muted")}>
            {s.done ? <Check size={14} strokeWidth={3} /> : i + 1}
          </span>
          <span className={cx("mt-1.5 text-[11px] leading-tight font-bold", s.current ? "text-brand" : s.done ? "text-ink" : "text-muted")}>{s.label}</span>
        </li>
      ))}
    </ol>
  );
}

/** <img> with a graceful emoji/gradient fallback (broken or missing images never leave a hole). */
export function Img({ src, alt, className, fallback = "🛍️", ...rest }: Omit<React.ImgHTMLAttributes<HTMLImageElement>, "src"> & { src?: string | null; fallback?: string }) {
  const [bad, setBad] = useState(false);
  useEffect(() => setBad(false), [src]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!src || bad)
    return <div className={cx("grid place-items-center bg-gradient-to-br from-brand-soft to-brand-tint text-4xl", className)} role="img" aria-label={alt}>{fallback}</div>;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt={alt ?? ""} className={className} loading="lazy" decoding="async" onError={() => setBad(true)} {...rest} />;
}

export function Tabs<T extends string>({ value, onChange, items, className }: { value: T; onChange: (v: T) => void; items: { key: T; label: string; count?: number }[]; className?: string }) {
  return (
    <div className={cx("no-scrollbar flex gap-1.5 overflow-x-auto", className)} role="tablist">
      {items.map((t) => (
        <button key={t.key} role="tab" aria-selected={value === t.key} onClick={() => onChange(t.key)} className={cx("chip", value === t.key && "chip-on")}>
          {t.label}{t.count != null && <span className="rounded-full bg-black/10 px-1.5 text-[10px]">{t.count}</span>}
        </button>
      ))}
    </div>
  );
}

export function useDebounced<T>(value: T, ms = 250): T {
  const [v, setV] = useState(value);
  useEffect(() => { const t = setTimeout(() => setV(value), ms); return () => clearTimeout(t); }, [value, ms]);
  return v;
}

export function useOutsideClick<T extends HTMLElement>(cb: () => void) {
  const ref = useRef<T>(null);
  useEffect(() => {
    const h = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) cb(); };
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, [cb]);
  return ref;
}
