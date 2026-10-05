/* Pricing + formatting helpers.  Customer price = round(AED × rate) + Wasla fee (SYP) — same rule as the backend. */

export type Currency = { aed_to_syp: number; product_fee_aed: number; accessory_fee_aed: number };
export const DEFAULT_CURRENCY: Currency = { aed_to_syp: 3900, product_fee_aed: 75, accessory_fee_aed: 50 };

export function feeSyp(c: Currency, kind: string): number {
  if (kind === "accessory") return Number(c.accessory_fee_aed ?? 50);
  if (kind === "product") return Number(c.product_fee_aed ?? 75);
  return 0;
}

export function aedToSyp(c: Currency, aed: number, kind: string = "raw"): number {
  return Math.round(Number(aed || 0) * Number(c.aed_to_syp || 0)) + feeSyp(c, kind);
}

export function formatSyp(n: number | string | null | undefined): string {
  return `${Math.round(Number(n ?? 0)).toLocaleString("en-US")} ل.س`;
}

export function formatNum(n: number | string | null | undefined): string {
  return Math.round(Number(n ?? 0)).toLocaleString("en-US");
}

export function formatAed(n: number | string | null | undefined): string {
  return `${Number(n ?? 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} د.إ`;
}

export function effectivePrice(p: { price: number; sale_price?: number | null } | null | undefined): number {
  if (!p) return 0;
  return p.sale_price ? Number(p.sale_price) : Number(p.price);
}

export function hasDiscount(p: { price: number; sale_price?: number | null } | null | undefined): boolean {
  return !!p?.sale_price && Number(p.sale_price) < Number(p.price);
}

export function discountPct(p: { price: number; sale_price?: number | null }): number {
  return hasDiscount(p) ? Math.round((1 - Number(p.sale_price) / Number(p.price)) * 100) : 0;
}

const PLACEHOLDER_SIZES = ["os", "one size", "one-size", "onesize", "default", "free size", "free-size", "مقاس واحد", "—", "-"];
export function isPlaceholderSize(label: string | null | undefined): boolean {
  return PLACEHOLDER_SIZES.includes(String(label ?? "").trim().toLowerCase());
}

export function productUrl(id: number | string): string {
  return `/product/${Number(id)}`;
}

export function dateAr(iso?: string | null, withTime = false): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("ar-SY-u-nu-latn", {
    year: "numeric", month: "2-digit", day: "2-digit", ...(withTime ? { hour: "2-digit", minute: "2-digit" } : {}),
  });
}

export function timeAgo(iso?: string | null): string {
  if (!iso) return "";
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return "الآن";
  if (s < 3600) return `قبل ${Math.floor(s / 60)} د`;
  if (s < 86400) return `قبل ${Math.floor(s / 3600)} س`;
  return `قبل ${Math.floor(s / 86400)} يوم`;
}

export function stars(n: number): string {
  const v = Math.max(0, Math.min(5, Math.round(Number(n) || 0)));
  return "★".repeat(v) + "☆".repeat(5 - v);
}

/** Order of garment sizes: XS..5XL, baby ranges (3-6M), numeric. */
const LETTERS: Record<string, number> = {
  XXXXS: 1, "3XS": 1, XXS: 2, "2XS": 2, XS: 3, S: 4, M: 5, L: 6, XL: 7, XXL: 8, "2XL": 8, XXXL: 9, "3XL": 9, "4XL": 10, "5XL": 11, "6XL": 12, "7XL": 13,
  ONESIZE: 50, OS: 50, FREE: 50,
};
export function sizeRank(label: string): [number, number, number] {
  const raw = String(label || "").trim();
  const key = raw.replace(/\s+/g, "").toUpperCase();
  if (LETTERS[key] != null) return [0, LETTERS[key], 0];
  const range = raw.match(/(\d+)\s*[-–/]\s*(\d+)\s*(Y|YEARS?|سنة|سنوات|M|MO|MONTHS?|شهر|شهور)?/i);
  if (range) {
    const unit = String(range[3] || "M").toUpperCase();
    const mult = unit.startsWith("Y") || unit.includes("سنة") ? 12 : 1;
    return [1, Number(range[1]) * mult, Number(range[2]) * mult];
  }
  const num = raw.match(/^(\d+(?:\.\d+)?)/);
  if (num) return [2, Math.round(Number(num[1]) * 10), 0];
  return [9, 0, 0];
}
export function sortSizes<T>(items: T[], nameOf: (x: T) => string = (x: any) => x?.name ?? x?.size_name ?? String(x)): T[] {
  return [...items].sort((a, b) => {
    const l = sizeRank(nameOf(a)), r = sizeRank(nameOf(b));
    for (let i = 0; i < 3; i++) if (l[i] !== r[i]) return l[i] - r[i];
    return nameOf(a).localeCompare(nameOf(b), "ar");
  });
}

export function cx(...c: (string | false | null | undefined)[]): string {
  return c.filter(Boolean).join(" ");
}

/** Absolute-ish URL helper: `/storage/..` and `/api/..` stay relative (proxied), external URLs pass through. */
export function media(src?: string | null): string | null {
  if (!src) return null;
  return src;
}

export const GOVERNORATES = ["دمشق", "ريف دمشق", "حلب", "حمص", "حماة", "اللاذقية", "طرطوس", "إدلب", "درعا", "السويداء", "القنيطرة", "دير الزور", "الرقة", "الحسكة"];
