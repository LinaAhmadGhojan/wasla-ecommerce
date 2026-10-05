"use client";

import { useCallback, useEffect, useSyncExternalStore } from "react";
import { api, getToken } from "./api";

/* module-level store so every heart button on the page shares one wishlist-ids fetch */
let ids = new Set<number>();
let loaded = false;
let loading: Promise<void> | null = null;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

async function load() {
  if (loaded || loading) return loading;
  if (!getToken()) { loaded = true; ids = new Set(); emit(); return; }
  loading = api.get<{ product_ids: number[] }>("/v1/wishlist/ids")
    .then((d) => { ids = new Set(d.product_ids.map(Number)); })
    .catch(() => { ids = new Set(); })
    .finally(() => { loaded = true; loading = null; emit(); });
  return loading;
}

export function resetWishlist() {
  loaded = false; loading = null; ids = new Set(); emit();
}

let snapshotVersion = 0;
let cachedSnap = { v: 0, ids };
function snapshot() {
  if (cachedSnap.ids !== ids) cachedSnap = { v: ++snapshotVersion, ids };
  return cachedSnap;
}

export function useWishlist() {
  const snap = useSyncExternalStore((cb) => { subs.add(cb); return () => subs.delete(cb); }, snapshot, () => cachedSnap);
  useEffect(() => { load(); }, []);
  const has = useCallback((id: number | string) => snap.ids.has(Number(id)), [snap]);
  const toggle = useCallback(async (id: number | string, listId?: number) => {
    const n = Number(id);
    const was = ids.has(n);
    const next = new Set(ids);
    if (was) next.delete(n); else next.add(n);
    ids = next; emit();
    try {
      if (was) await api.delete(`/v1/wishlist/${n}`);
      else await api.post("/v1/wishlist", { product_id: n, list_id: listId });
      return !was;
    } catch (e) {
      const back = new Set(ids);
      if (was) back.add(n); else back.delete(n);
      ids = back; emit();
      throw e;
    }
  }, []);
  return { has, toggle, count: snap.ids.size };
}
