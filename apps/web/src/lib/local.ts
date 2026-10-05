/* Browser-side state: guest cart, compare tray, recently viewed, recent searches, last channel. */

function read<T>(key: string, fallback: T): T {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}
function write(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* quota / private mode */
  }
}

/* ─────────────── guest cart ─────────────── */
export const GUEST_CART_KEY = "wasla_guest_cart";
export type GuestItem = {
  id: string;
  type: "local" | "external" | "express";
  quantity: number;
  saved_for_later?: boolean;
  unit_price: number;
  product_name?: string;
  image?: string | null;
  [k: string]: any;
};

function emitCart() {
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent("wasla-cart-changed"));
}
export function getGuestCart(): GuestItem[] {
  return read<GuestItem[]>(GUEST_CART_KEY, []);
}
function putGuestCart(items: GuestItem[]): GuestItem[] {
  write(GUEST_CART_KEY, items);
  emitCart();
  return items;
}
export function guestCartCount(): number {
  return getGuestCart().filter((i) => !i.saved_for_later).reduce((s, i) => s + Number(i.quantity || 0), 0);
}

export function addLocalGuestItem(o: { product: any; variant?: any; quantity?: number }) {
  const items = getGuestCart();
  const variantId = o.variant?.id ?? null;
  const ex = items.find((i) => i.type === "local" && i.product_id === o.product.id && (i.variant_id ?? null) === variantId && !i.saved_for_later);
  if (ex) ex.quantity = Number(ex.quantity) + Number(o.quantity ?? 1);
  else
    items.push({
      id: `local-${o.product.id}-${variantId ?? 0}-${Date.now()}`, type: "local", product_id: o.product.id, variant_id: variantId,
      quantity: Number(o.quantity ?? 1), product: o.product, variant: o.variant ?? null,
      unit_price: Number(o.variant?.sale_price || o.variant?.price || o.product.sale_price || o.product.price || 0),
    });
  return putGuestCart(items);
}

export function addExternalGuestItem(o: { preview: any; quantity?: number }) {
  const items = getGuestCart();
  const url = o.preview.product?.external_url;
  const sel = o.preview.product?.selected || {};
  const sku = sel.sku || "";
  const ex = items.find((i) => i.type === "external" && i.external_url === url && (i.sku || "") === sku);
  if (ex) ex.quantity = Number(ex.quantity) + Number(o.quantity ?? 1);
  else {
    const colorName = sel.color_name || sel.color || "";
    const sizeName = sel.size_name || sel.size || "";
    items.push({
      id: `external-${Date.now()}`, type: "external", quantity: Number(o.quantity ?? 1), external_url: url,
      external_product_id: o.preview.product?.external_product_id ?? null, platform: o.preview.platform,
      product_name: o.preview.product?.name, image: o.preview.product?.image, quote: o.preview.quote,
      unit_price: Number(o.preview.quote?.total || 0), sku, color: sel.color ?? null, color_name: colorName, size: sel.size ?? null,
      size_name: sizeName, goods_id: o.preview.product?.goods_id ?? null,
      variant_data: { sku, color: sel.color ?? null, color_name: colorName, size: sel.size ?? null, size_name: sizeName,
                      goods_id: o.preview.product?.goods_id ?? null, image: o.preview.product?.image ?? null, quote: o.preview.quote },
    });
  }
  return putGuestCart(items);
}

export function addExpressGuestItem(o: { item: any; store?: any; quantity?: number; variant?: any; extras?: any[]; unitPrice?: number | null }) {
  const items = getGuestCart();
  const variantId = o.variant?.id ?? null;
  const extrasKey = (o.extras || []).map((e) => e.id).sort().join("-");
  const ex = items.find((i) => i.type === "express" && i.express_item_id === o.item.id && (i.variant_id ?? null) === variantId && (i.extras_key || "") === extrasKey && !i.saved_for_later);
  const price = Number(o.unitPrice ?? o.variant?.priceNum ?? o.item.priceNum ?? 0);
  const optionLabel = [o.variant?.label, ...(o.extras || []).map((e) => `${e.group}: ${e.label}`)].filter(Boolean).join(" · ");
  if (ex) ex.quantity = Number(ex.quantity) + Number(o.quantity ?? 1);
  else
    items.push({
      id: `express-${o.item.id}-${variantId ?? 0}-${Date.now()}`, type: "express", express_item_id: o.item.id,
      express_store_id: o.item.storeId ?? o.store?.id ?? null, variant_id: variantId, variant_label: o.variant?.label ?? null,
      extras: o.extras || [], extras_key: extrasKey, quantity: Number(o.quantity ?? 1), product_name: o.item.name, image: o.item.image,
      store_name: o.item.store || o.store?.name || "", unit_price: price, option_label: optionLabel, channel: "express",
    });
  return putGuestCart(items);
}

export function updateGuestQty(id: string, quantity: number) {
  return putGuestCart(getGuestCart().map((i) => (i.id === id ? { ...i, quantity } : i)).filter((i) => i.quantity > 0));
}
export function removeGuestItem(id: string) {
  return putGuestCart(getGuestCart().filter((i) => i.id !== id));
}
export function saveGuestForLater(id: string) {
  return putGuestCart(getGuestCart().map((i) => (i.id === id ? { ...i, saved_for_later: true } : i)));
}
export function moveGuestToCart(id: string) {
  return putGuestCart(getGuestCart().map((i) => (i.id === id ? { ...i, saved_for_later: false } : i)));
}
export function clearGuestWhere(pred: (i: GuestItem) => boolean) {
  return putGuestCart(getGuestCart().filter((i) => !pred(i)));
}

/* ─────────────── compare tray (max 3) ─────────────── */
const COMPARE_KEY = "wasla_compare_ids";
const COMPARE_MAX = 3;
export function getCompareIds(): number[] {
  const raw = read<unknown>(COMPARE_KEY, []);
  return Array.isArray(raw) ? raw.map(Number).filter((n) => n > 0) : [];
}
function setCompare(ids: number[]) {
  const next = ids.slice(0, COMPARE_MAX);
  write(COMPARE_KEY, next);
  window.dispatchEvent(new CustomEvent("wasla:compare-changed", { detail: next }));
  return next;
}
export function isInCompare(id: number | string) {
  return getCompareIds().includes(Number(id));
}
export function toggleCompare(id: number | string) {
  const n = Number(id);
  let ids = getCompareIds();
  if (ids.includes(n)) ids = ids.filter((x) => x !== n);
  else ids = ids.length >= COMPARE_MAX ? [...ids.slice(1), n] : [...ids, n];
  return setCompare(ids);
}
export const removeCompare = (id: number | string) => setCompare(getCompareIds().filter((x) => x !== Number(id)));
export const clearCompare = () => setCompare([]);

/* ─────────────── recently viewed + recent searches ─────────────── */
export function trackProductView(id: number) {
  const list = [id, ...getRecentlyViewedIds().filter((x) => x !== id)].slice(0, 16);
  write("wasla_recently_viewed", list);
}
export function getRecentlyViewedIds(): number[] {
  const raw = read<unknown>("wasla_recently_viewed", []);
  return Array.isArray(raw) ? raw.map(Number).filter((n) => n > 0) : [];
}
export const getRecentSearches = (): string[] => read<string[]>("wasla_recent_searches", []).filter((x) => typeof x === "string" && x.trim());
export function pushRecentSearch(q: string) {
  const term = q.trim();
  if (term.length < 2) return getRecentSearches();
  const next = [term, ...getRecentSearches().filter((x) => x.toLowerCase() !== term.toLowerCase())].slice(0, 12);
  write("wasla_recent_searches", next);
  return next;
}
export function removeRecentSearch(q: string) {
  const next = getRecentSearches().filter((x) => x.toLowerCase() !== q.trim().toLowerCase());
  write("wasla_recent_searches", next);
  return next;
}
export function clearRecentSearches() {
  write("wasla_recent_searches", []);
  return [] as string[];
}

/* ─────────────── channel (store | express) ─────────────── */
export function getLastChannel(): "store" | "express" {
  return read<string>("wasla_last_channel", "store") === "express" ? "express" : "store";
}
export function rememberChannel(c: "store" | "express") {
  write("wasla_last_channel", c);
}
export function homeForChannel(user: { preferred_channel?: string } | null, redirect = "/"): string {
  if (redirect && redirect !== "/") return redirect;
  const pref = user?.preferred_channel || "both";
  if (pref === "express") return "/express";
  if (pref === "store") return "/";
  return getLastChannel() === "express" ? "/express" : "/";
}
