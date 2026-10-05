"use client";

import { WaslaMark } from "@/components/Logo";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { ClipboardList, Globe, Home, PackageOpen, Shirt, ShoppingCart, UtensilsCrossed, X, GitCompare } from "lucide-react";
import { useCart, useConfig } from "@/components/providers";
import { useChannel } from "@/lib/useChannel";
import { clearCompare, getCompareIds } from "@/lib/local";
import { cx } from "@/lib/format";

export function Footer() {
  const channel = useChannel();
  const cfg = useConfig();
  const brand = channel === "express" ? "bg-brand-deep" : "bg-brand-deep";
  return (
    <footer className={cx("mt-16 text-white/90", brand)} dir="rtl">
      <div className="wrap grid gap-8 py-10 md:grid-cols-[1.4fr_1fr_1fr_1.2fr]">
        <div>
          <div className="flex items-center gap-3">
            <WaslaMark className="h-12 text-white" />
            <div>
              <p className="text-lg font-extrabold text-white">وصلة</p>
              <p className="text-sm text-white/70">متاجر كثيرة… وصلة واحدة</p>
            </div>
          </div>
          <p className="mt-4 max-w-sm text-sm leading-relaxed text-white/70">
            سوق إلكتروني سوري: منتجات محلية، شي إن والمتاجر العالمية، وتوصيل طعام ومشاوير — بأسعار واضحة بالليرة السورية وتتبع كامل لطلبك.
          </p>
        </div>
        <div>
          <h4 className="mb-3 text-sm font-extrabold text-white">تسوق</h4>
          <ul className="space-y-2 text-sm">
            {[["/shop", "المتجر"], ["/browse", "تسوق عالمي"], ["/buy-from-anywhere", "لصق رابط منتج"], ["/compare", "مقارنة المنتجات"], ["/cart", "السلة"]].map(([h, l]) => (
              <li key={h}><Link className="text-white/75 hover:text-white" href={h}>{l}</Link></li>
            ))}
          </ul>
        </div>
        <div>
          <h4 className="mb-3 text-sm font-extrabold text-white">طلباتي</h4>
          <ul className="space-y-2 text-sm">
            {[["/express", "مطاعم ومتاجر قريبة"], ["/express/errand", "مشوار وشحن"], ["/my-requests", "متابعة الطلبات"], ["/profile", "حسابي"], ["/addresses", "عناويني"]].map(([h, l]) => (
              <li key={h}><Link className="text-white/75 hover:text-white" href={h}>{l}</Link></li>
            ))}
          </ul>
        </div>
        <div>
          <h4 className="mb-3 text-sm font-extrabold text-white">طرق الدفع</h4>
          <div className="flex flex-wrap gap-2">
            {Object.entries(cfg.payments.methods).map(([k, label]) => (
              <span key={k} className="flex items-center gap-1.5 rounded-xl bg-white px-2.5 py-1.5 text-[11px] font-extrabold text-ink">
                {cfg.payments.icons[k] && /* eslint-disable-next-line @next/next/no-img-element */ <img src={cfg.payments.icons[k]} alt="" className="size-5 object-contain" />}{label}
              </span>
            ))}
          </div>
          {cfg.store.whatsapp_support && (
            <a href={`https://wa.me/${cfg.store.whatsapp_support}`} target="_blank" rel="noreferrer" className="btn btn-sm mt-4 bg-emerald-500 text-white hover:bg-emerald-600">راسلينا على واتساب</a>
          )}
        </div>
      </div>
      <div className="border-t border-white/10 py-4 text-center text-xs text-white/60">© {new Date().getFullYear()} وصلة. جميع الحقوق محفوظة.</div>
    </footer>
  );
}

export function BottomNav() {
  const channel = useChannel();
  const path = usePathname() || "/";
  const { count } = useCart();
  useEffect(() => {
    document.body.classList.add("has-bottom-nav");
    return () => document.body.classList.remove("has-bottom-nav");
  }, []);
  const express = channel === "express";
  const items = express
    ? [
        { key: "home", href: "/express", label: "الرئيسية", icon: Home, on: path === "/express" || path.startsWith("/express/stores") || path.startsWith("/express/items") },
        { key: "store", href: "/", label: "ملابس", icon: Shirt, on: false },
        { key: "cart", href: "/cart", label: "السلة", icon: ShoppingCart, on: path.startsWith("/cart") || path.startsWith("/checkout") },
        { key: "errand", href: "/express/errand", label: "على بابك", icon: PackageOpen, on: path.startsWith("/express/errand") },
        { key: "orders", href: "/my-requests", label: "متابعة", icon: ClipboardList, on: path.startsWith("/my-requests") || path.startsWith("/orders") },
      ]
    : [
        { key: "home", href: "/", label: "الرئيسية", icon: Home, on: path === "/" || path.startsWith("/shop") || path.startsWith("/product") },
        { key: "express", href: "/express", label: "أكل", icon: UtensilsCrossed, on: false },
        { key: "cart", href: "/cart", label: "السلة", icon: ShoppingCart, on: path.startsWith("/cart") || path.startsWith("/checkout") },
        { key: "browse", href: "/browse", label: "عالمي", icon: Globe, on: path.startsWith("/browse") || path.startsWith("/buy-from-anywhere") },
        { key: "orders", href: "/my-requests", label: "متابعة", icon: ClipboardList, on: path.startsWith("/my-requests") || path.startsWith("/orders") },
      ];
  return (
    <nav aria-label="التنقل الرئيسي" className="pointer-events-none fixed inset-x-0 bottom-0 z-50 px-3 pb-[calc(0.6rem+env(safe-area-inset-bottom))] lg:hidden">
      <ul className="pointer-events-auto mx-auto flex max-w-md items-stretch justify-between gap-1 rounded-[1.75rem] bg-white/95 p-1.5 shadow-[0_14px_40px_-12px_rgba(7,88,106,.5)] ring-1 ring-brand/20 backdrop-blur">
        {items.map(({ key, href, label, icon: I, on }) => (
          <li key={key} className={cx("min-w-0 transition-all", on ? "flex-[1.25]" : "flex-1")}>
            <Link href={href} aria-current={on ? "page" : undefined} className={cx("relative flex h-full flex-col items-center justify-center gap-0.5 rounded-[1.25rem] px-1 py-2 text-[11px] font-extrabold leading-tight transition", on ? "bg-brand text-white shadow-[0_8px_18px_-8px_var(--brand)]" : "text-muted hover:bg-brand-tint")}>
              <span className="relative grid place-items-center">
                <I size={21} strokeWidth={on ? 2.2 : 1.8} />
                {key === "cart" && count > 0 && <em className="absolute -end-2 -top-1.5 grid min-w-4 place-items-center rounded-full bg-rose-500 px-1 text-[9px] font-extrabold not-italic leading-4 text-white ring-2 ring-white">{count}</em>}
              </span>
              <span className="truncate">{label}</span>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

export function CompareBar() {
  const [ids, setIds] = useState<number[]>([]);
  useEffect(() => {
    setIds(getCompareIds());
    const h = (e: Event) => setIds((e as CustomEvent).detail || getCompareIds());
    window.addEventListener("wasla:compare-changed", h);
    return () => window.removeEventListener("wasla:compare-changed", h);
  }, []);
  if (!ids.length) return null;
  return (
    <div className="fixed inset-x-3 bottom-24 z-40 mx-auto flex max-w-md animate-pop items-center gap-3 rounded-2xl bg-brand-deep px-4 py-3 text-white shadow-pop lg:bottom-6">
      <GitCompare size={18} />
      <span className="flex-1 text-sm font-extrabold">{ids.length} منتج للمقارنة</span>
      <Link href={`/compare?ids=${ids.join(",")}`} className="btn btn-white btn-sm">قارن الآن</Link>
      <button aria-label="مسح" onClick={() => clearCompare()} className="grid size-8 place-items-center rounded-full hover:bg-white/15"><X size={16} /></button>
    </div>
  );
}
