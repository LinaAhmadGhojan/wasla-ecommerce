"use client";

import { resetWishlist } from "@/lib/wishlist";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { api, getToken, setUnauthorizedHandler, TOKEN_KEY, USER_KEY } from "@/lib/api";
import { aedToSyp, Currency, DEFAULT_CURRENCY, formatSyp } from "@/lib/format";
import { clearGuestWhere, getGuestCart, guestCartCount, rememberChannel } from "@/lib/local";

/* ───────────────────────── config (currency, payments, shipping) ───────────────────────── */
export type AppConfig = {
  currency: Currency & { label_syp?: string };
  payments: {
    methods: Record<string, string>; instructions: Record<string, string>; icons: Record<string, string>;
    brand: Record<string, { color: string; short: string }>; accounts: Record<string, string>; rules: Record<string, any>; no_receipt: string[];
  };
  shipping: { methods: Record<string, { label: string; fee: number; eta: string }>; gift_wrapping_fee: number };
  auth: { google: boolean; apple: boolean; google_client_id?: string | null };
  store: { name: string; whatsapp_support?: string | null; maintenance_mode: boolean };
  governorates: string[];
  warehouse: { lat: number; lng: number; label: string };
};

const FALLBACK: AppConfig = {
  currency: { ...DEFAULT_CURRENCY },
  payments: { methods: {}, instructions: {}, icons: {}, brand: {}, accounts: {}, rules: {}, no_receipt: [] },
  shipping: { methods: { standard: { label: "شحن عادي", fee: 0, eta: "2–5 أيام" } }, gift_wrapping_fee: 15 },
  auth: { google: false, apple: false },
  store: { name: "وصلة", maintenance_mode: false },
  governorates: [],
  warehouse: { lat: 33.5138, lng: 36.2765, label: "مستودع وصلة" },
};

type ConfigCtx = AppConfig & {
  ready: boolean;
  /** Customer price in SYP for an AED amount (`kind` adds the Wasla fee; 'raw' = plain conversion). */
  syp: (aed: number, kind?: string) => number;
  money: (aed: number, kind?: string) => string;
  reload: () => void;
};
const ConfigContext = createContext<ConfigCtx | null>(null);
export const useConfig = () => useContext(ConfigContext)!;

function ConfigProvider({ children }: { children: React.ReactNode }) {
  const [cfg, setCfg] = useState<AppConfig>(FALLBACK);
  const [ready, setReady] = useState(false);
  const load = useCallback(() => {
    api.get<AppConfig>("/v1/config").then((c) => setCfg({ ...FALLBACK, ...c })).catch(() => {}).finally(() => setReady(true));
  }, []);
  useEffect(load, [load]);
  const value = useMemo<ConfigCtx>(() => ({
    ...cfg, ready, reload: load,
    syp: (aed, kind = "raw") => aedToSyp(cfg.currency, aed, kind),
    money: (aed, kind = "raw") => formatSyp(aedToSyp(cfg.currency, aed, kind)),
  }), [cfg, ready, load]);
  return <ConfigContext.Provider value={value}>{children}</ConfigContext.Provider>;
}

/* ───────────────────────── auth ───────────────────────── */
export type User = {
  id: number; name: string; email: string; phone?: string | null; avatar?: string | null; role?: string | null;
  preferred_channel?: string; store_credit_syp: number; phone_verified?: boolean; email_verified?: boolean;
  locale?: string; preferred_currency?: string; privacy_settings?: Record<string, boolean>; has_google?: boolean; has_apple?: boolean;
};
type AuthCtx = {
  user: User | null; token: string | null; ready: boolean;
  login: (token: string, user: User) => void;
  logout: (callApi?: boolean) => Promise<void>;
  refresh: () => Promise<User | null>;
  setUser: (u: User) => void;
  isAdmin: boolean;
};
const AuthContext = createContext<AuthCtx | null>(null);
export const useAuth = () => useContext(AuthContext)!;

function AuthProvider({ children }: { children: React.ReactNode }) {
  const [token, setToken] = useState<string | null>(null);
  const [user, setUserState] = useState<User | null>(null);
  const [ready, setReady] = useState(false);

  const persist = (t: string | null, u: User | null) => {
    try {
      if (t) localStorage.setItem(TOKEN_KEY, t); else localStorage.removeItem(TOKEN_KEY);
      if (u) localStorage.setItem(USER_KEY, JSON.stringify(u)); else localStorage.removeItem(USER_KEY);
    } catch { /* ignore */ }
  };

  const clear = useCallback(() => {
    setToken(null); setUserState(null); persist(null, null); resetWishlist();
  }, []);

  const syncGuestCart = useCallback(async () => {
    const guest = getGuestCart().filter((i) => i.type === "local");
    for (const it of guest) {
      try {
        await api.post("/cart/items", { product_id: it.product_id, variant_id: it.variant_id || null, quantity: it.quantity, saved_for_later: !!it.saved_for_later });
      } catch { /* keep going */ }
    }
    if (guest.length) clearGuestWhere((i) => i.type === "local");
  }, []);

  const refresh = useCallback(async () => {
    if (!getToken()) return null;
    try {
      const u = await api.get<User>("/auth/profile");
      setUserState(u); persist(getToken(), u);
      await syncGuestCart();
      return u;
    } catch (e: any) {
      if (e?.status === 401) clear();
      return null;
    }
  }, [clear, syncGuestCart]);

  useEffect(() => {
    setUnauthorizedHandler(clear);
    const t = getToken();
    if (!t) { setReady(true); return; }
    setToken(t);
    try { const raw = localStorage.getItem(USER_KEY); if (raw) setUserState(JSON.parse(raw)); } catch { /* ignore */ }
    refresh().finally(() => setReady(true));
    return () => setUnauthorizedHandler(null);
  }, [clear, refresh]);

  const login = useCallback((t: string, u: User) => {
    setToken(t); setUserState(u); persist(t, u); resetWishlist();
    syncGuestCart().finally(() => window.dispatchEvent(new CustomEvent("wasla-cart-changed")));
  }, [syncGuestCart]);

  const logout = useCallback(async (callApi = true) => {
    if (callApi) { try { await api.post("/auth/logout"); } catch { /* ignore */ } }
    clear();
    window.dispatchEvent(new CustomEvent("wasla-cart-changed"));
  }, [clear]);

  const value = useMemo<AuthCtx>(() => ({
    user, token, ready, login, logout, refresh, setUser: (u) => { setUserState(u); persist(getToken(), u); }, isAdmin: user?.role === "admin",
  }), [user, token, ready, login, logout, refresh]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

/* ───────────────────────── cart badge ───────────────────────── */
type CartCtx = { count: number; refresh: () => Promise<void> };
const CartContext = createContext<CartCtx>({ count: 0, refresh: async () => {} });
export const useCart = () => useContext(CartContext);

function CartProvider({ children }: { children: React.ReactNode }) {
  const { token, ready } = useAuth();
  const [count, setCount] = useState(0);
  const refresh = useCallback(async () => {
    let server = 0;
    if (getToken()) {
      try {
        const d = await api.get<{ items: { quantity: number }[] }>("/cart");
        server = (d.items || []).reduce((s, i) => s + Number(i.quantity || 0), 0);
      } catch { /* 401 handled globally */ }
    }
    setCount(server + guestCartCount());
  }, []);
  useEffect(() => { if (ready) refresh(); }, [ready, token, refresh]);
  useEffect(() => {
    const h = () => { refresh(); };
    window.addEventListener("wasla-cart-changed", h);
    window.addEventListener("storage", h);
    return () => { window.removeEventListener("wasla-cart-changed", h); window.removeEventListener("storage", h); };
  }, [refresh]);
  return <CartContext.Provider value={{ count, refresh }}>{children}</CartContext.Provider>;
}

/* ───────────────────────── toasts ───────────────────────── */
type Toast = { id: number; text: string; kind: "ok" | "err" | "info" };
type ToastCtx = { toast: (text: string, kind?: Toast["kind"]) => void };
const ToastContext = createContext<ToastCtx>({ toast: () => {} });
export const useToast = () => useContext(ToastContext).toast;

function ToastProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const seq = useRef(0);
  const toast = useCallback((text: string, kind: Toast["kind"] = "ok") => {
    const id = ++seq.current;
    setItems((s) => [...s.slice(-3), { id, text, kind }]);
    setTimeout(() => setItems((s) => s.filter((t) => t.id !== id)), 3600);
  }, []);
  return (
    <ToastContext.Provider value={{ toast }}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 bottom-24 z-[120] flex flex-col items-center gap-2 px-4 lg:bottom-6" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} role="status" className={`pointer-events-auto animate-pop rounded-2xl px-4 py-2.5 text-sm font-bold text-white shadow-pop ${
            t.kind === "err" ? "bg-red-700" : t.kind === "info" ? "bg-slate-800" : "bg-brand-deep"}`}>
            {t.kind === "ok" ? "✓ " : t.kind === "err" ? "⚠ " : ""}{t.text}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

/* ───────────────────────── channel (store | express | admin) ───────────────────────── */
function ChannelSync() {
  const path = usePathname() || "/";
  useEffect(() => {
    const channel = path.startsWith("/admin") ? "admin" : path.startsWith("/express") ? "express" : "store";
    document.documentElement.dataset.channel = channel;
    if (channel === "express" || channel === "store") {
      // sticky channel for neutral pages (cart / profile / orders)
      const neutral = ["/cart", "/checkout", "/profile", "/addresses", "/favorites", "/my-requests", "/orders", "/login", "/register", "/order-confirmation"];
      if (!neutral.some((p) => path.startsWith(p))) rememberChannel(channel);
      else if (typeof window !== "undefined") {
        try { if (localStorage.getItem("wasla_last_channel") === "express") document.documentElement.dataset.channel = "express"; } catch { /* ignore */ }
      }
    }
  }, [path]);
  return null;
}

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <ConfigProvider>
      <AuthProvider>
        <CartProvider>
          <ToastProvider>
            <ChannelSync />
            {children}
          </ToastProvider>
        </CartProvider>
      </AuthProvider>
    </ConfigProvider>
  );
}
