"use client";

import { WaslaLogo } from "@/components/Logo";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { Bell, ChevronDown, Globe, Heart, LogOut, Menu, Package, Search, ShoppingCart, User, UserCog, X, MapPin, UtensilsCrossed, Store } from "lucide-react";
import { useAuth, useCart } from "@/components/providers";
import { useOutsideClick } from "@/components/ui";
import { useChannel } from "@/lib/useChannel";
import { cx } from "@/lib/format";
import { api } from "@/lib/api";

function SearchBox({ channel, className }: { channel: "store" | "express"; className?: string }) {
  const router = useRouter();
  const params = useSearchParams();
  const [q, setQ] = useState(params.get("q") || "");
  useEffect(() => setQ(params.get("q") || ""), [params]);
  const target = channel === "express" ? "/express" : "/shop";
  return (
    <form
      role="search"
      className={cx("flex h-11 min-w-0 flex-1 items-center overflow-hidden rounded-full bg-white/95 shadow-inner ring-1 ring-black/5 transition focus-within:bg-white focus-within:ring-4 focus-within:ring-white/30", className)}
      onSubmit={(e) => {
        e.preventDefault();
        router.push(q.trim() ? `${target}?q=${encodeURIComponent(q.trim())}` : target);
      }}
    >
      <input
        type="search" value={q} onChange={(e) => setQ(e.target.value)} aria-label="بحث"
        placeholder={channel === "express" ? "ابحث عن مطعم أو طبق…" : "ابحثي عن منتج أو براند…"}
        className="h-full min-w-0 flex-1 bg-transparent px-4 text-sm text-ink outline-none placeholder:text-muted"
      />
      <button type="submit" aria-label="بحث" className="grid h-full w-12 shrink-0 place-items-center text-brand hover:bg-brand-soft"><Search size={19} /></button>
    </form>
  );
}

function IconLink({ href, label, icon, badge, active }: { href: string; label: string; icon: React.ReactNode; badge?: number; active?: boolean }) {
  return (
    <Link href={href} className={cx("relative flex min-w-[3.4rem] flex-col items-center gap-0.5 rounded-xl px-2 py-1.5 text-[11px] font-bold text-white/90 transition hover:bg-white/12 hover:text-white", active && "bg-white/18 text-white")}>
      {icon}
      <span>{label}</span>
      {!!badge && <em className="absolute start-1.5 top-0 grid min-w-4 place-items-center rounded-full bg-rose-500 px-1 text-[10px] font-extrabold not-italic leading-4 text-white ring-2 ring-[var(--header-to)]">{badge}</em>}
    </Link>
  );
}

function AccountMenu({ channel }: { channel: "store" | "express" }) {
  const { user, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const ref = useOutsideClick<HTMLDivElement>(() => setOpen(false));
  const router = useRouter();
  if (!user)
    return <Link href="/login" className="btn btn-white btn-sm !min-h-10 !rounded-full px-5">دخول</Link>;
  const item = "flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-bold text-ink hover:bg-brand-soft";
  return (
    <div className="relative" ref={ref}>
      <button onClick={() => setOpen((v) => !v)} aria-expanded={open} className="flex items-center gap-2 rounded-full bg-white/15 py-1 ps-1 pe-3 text-white transition hover:bg-white/25">
        <span className="grid size-8 place-items-center rounded-full bg-white text-sm font-extrabold text-brand">{user.name?.[0] || "و"}</span>
        <span className="hidden max-w-24 truncate text-xs font-bold xl:block">{user.name}</span>
        <ChevronDown size={14} className={cx("transition", open && "rotate-180")} />
      </button>
      {open && (
        <div className="absolute end-0 top-[calc(100%+8px)] z-50 w-60 animate-pop rounded-2xl border border-line bg-white p-2 shadow-pop">
          <div className="border-b border-line px-3 pb-2.5 pt-1.5">
            <p className="truncate text-sm font-extrabold">{user.name}</p>
            <p className="truncate text-xs text-muted">{user.email}</p>
            <p className="mt-1.5 inline-block rounded-full bg-brand-soft px-2.5 py-0.5 text-[11px] font-extrabold text-brand-strong">رصيدك: {Number(user.store_credit_syp).toLocaleString("en-US")} ل.س</p>
          </div>
          <div className="pt-1.5" onClick={() => setOpen(false)}>
            <Link href="/profile" className={item}><User size={17} /> حسابي</Link>
            <Link href="/my-requests" className={item}><Package size={17} /> متابعة الطلبات</Link>
            <Link href="/addresses" className={item}><MapPin size={17} /> عناويني</Link>
            <Link href="/favorites" className={item}><Heart size={17} /> المفضلة</Link>
            {user.role === "admin" && <Link href="/admin" className={item}><UserCog size={17} /> لوحة الإدارة</Link>}
            <button className={cx(item, "w-full text-danger")} onClick={async () => { await logout(); router.push("/"); }}><LogOut size={17} /> تسجيل الخروج</button>
          </div>
        </div>
      )}
    </div>
  );
}

function Notifications() {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<{ unread_count: number; notifications: any[] }>({ unread_count: 0, notifications: [] });
  const ref = useOutsideClick<HTMLDivElement>(() => setOpen(false));
  useEffect(() => {
    if (!user) return;
    const load = () => api.get("/v1/notifications").then(setData).catch(() => {});
    load();
    const t = setInterval(load, 60000);
    return () => clearInterval(t);
  }, [user]);
  if (!user) return null;
  return (
    <div className="relative hidden lg:block" ref={ref}>
      <button onClick={() => setOpen((v) => !v)} aria-label="الإشعارات" className="relative grid size-10 place-items-center rounded-full text-white hover:bg-white/15">
        <Bell size={20} />
        {data.unread_count > 0 && <span className="absolute end-1.5 top-1.5 size-2.5 rounded-full bg-rose-500 ring-2 ring-[var(--header-to)]" />}
      </button>
      {open && (
        <div className="absolute end-0 top-[calc(100%+8px)] z-50 w-80 animate-pop overflow-hidden rounded-2xl border border-line bg-white shadow-pop">
          <div className="flex items-center justify-between border-b border-line px-4 py-2.5">
            <b className="text-sm">الإشعارات</b>
            {data.unread_count > 0 && <button className="text-xs font-bold text-brand" onClick={() => api.post("/v1/notifications/read-all").then(() => setData({ ...data, unread_count: 0, notifications: data.notifications.map((n) => ({ ...n, read_at: "x" })) }))}>تعليم الكل كمقروء</button>}
          </div>
          <div className="max-h-80 overflow-y-auto">
            {data.notifications.length === 0 && <p className="p-6 text-center text-sm text-muted">لا توجد إشعارات.</p>}
            {data.notifications.map((n) => (
              <Link key={n.id} href={n.action_url || "/my-requests"} onClick={() => setOpen(false)} className={cx("block border-b border-line/60 px-4 py-2.5 hover:bg-brand-tint", !n.read_at && "bg-brand-soft/50")}>
                <p className="text-sm font-extrabold">{n.title}</p>
                {n.body && <p className="mt-0.5 text-xs text-muted">{n.body}</p>}
              </Link>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export function Header() {
  const channel = useChannel();
  const path = usePathname() || "/";
  const { count } = useCart();
  const { user } = useAuth();
  const [menu, setMenu] = useState(false);
  useEffect(() => setMenu(false), [path]);
  const express = channel === "express";

  return (
    <header className="sticky top-0 z-50 text-white shadow-[0_8px_26px_-14px_rgba(0,0,0,.55)]" style={{ background: "linear-gradient(135deg, var(--header-from), var(--header-to))" }}>
      <div className="wrap flex items-center gap-2 py-2 lg:gap-4">
        <Link href={express ? "/express" : "/"} aria-label="وصلة — الرئيسية" className="flex shrink-0 items-center gap-2">
          <WaslaLogo markClass="h-8 sm:h-9" textClass="text-[1.35rem] sm:text-2xl" />
        </Link>

        {/* channel switch */}
        <div className="hidden shrink-0 rounded-full bg-black/20 p-1 text-[11px] font-extrabold md:flex" role="tablist" aria-label="نوع التسوق">
          <Link href="/" role="tab" aria-selected={!express} className={cx("flex items-center gap-1 rounded-full px-3 py-1 transition", !express ? "bg-white text-brand-strong shadow" : "text-white/80 hover:text-white")}><Store size={14} /> تسوق</Link>
          <Link href="/express" role="tab" aria-selected={express} className={cx("flex items-center gap-1 rounded-full px-3 py-1 transition", express ? "bg-white text-brand-strong shadow" : "text-white/80 hover:text-white")}><UtensilsCrossed size={14} /> طلباتي</Link>
        </div>

        <Suspense fallback={<div className="hidden h-11 flex-1 lg:block" />}>
          <SearchBox channel={channel} className="hidden max-w-xl lg:flex" />
        </Suspense>

        <nav className="ms-auto hidden items-center gap-0.5 lg:flex" aria-label="التنقل السريع">
          <IconLink href="/favorites" label="المفضلة" icon={<Heart size={21} />} active={path.startsWith("/favorites")} />
          <IconLink href="/browse" label="عالمي" icon={<Globe size={21} />} active={path.startsWith("/browse")} />
          <IconLink href="/cart" label="السلة" icon={<ShoppingCart size={21} />} badge={count} active={path.startsWith("/cart")} />
          <Notifications />
          <div className="ms-1.5"><AccountMenu channel={channel} /></div>
        </nav>

        {/* mobile tools */}
        <div className="ms-auto flex items-center gap-0.5 lg:hidden">
          <Link href={user ? "/profile" : "/login"} aria-label="حسابي" className="grid size-10 place-items-center rounded-full hover:bg-white/15"><User size={21} /></Link>
          <Link href="/cart" aria-label="السلة" className="relative grid size-10 place-items-center rounded-full hover:bg-white/15">
            <ShoppingCart size={21} />
            {count > 0 && <em className="absolute end-0.5 top-0.5 grid min-w-4 place-items-center rounded-full bg-rose-500 px-1 text-[10px] font-extrabold not-italic leading-4 ring-2 ring-[var(--header-to)]">{count}</em>}
          </Link>
          <button onClick={() => setMenu((v) => !v)} aria-label={menu ? "إغلاق القائمة" : "فتح القائمة"} aria-expanded={menu} className="grid size-10 place-items-center rounded-full hover:bg-white/15">
            {menu ? <X size={22} /> : <Menu size={22} />}
          </button>
        </div>
      </div>

      <div className="wrap pb-2 lg:hidden">
        <Suspense fallback={<div className="h-11" />}><SearchBox channel={channel} /></Suspense>
      </div>

      {menu && (
        <>
          <button aria-label="إغلاق" className="fixed inset-0 top-[var(--hh,7rem)] z-40 bg-black/40 lg:hidden" onClick={() => setMenu(false)} />
          <nav className="absolute inset-x-3 top-full z-50 animate-pop rounded-3xl border border-line bg-white p-2 text-ink shadow-pop lg:hidden">
            <p className="px-3 py-1.5 text-xs font-extrabold text-muted">روابط سريعة</p>
            {[
              ["/", "تصفح المنتجات"], ["/express", "طلباتي — أكل وتوصيل"], ["/express/errand", "مشوار وشحن"], ["/browse", "تسوق شي إن والعالمي"],
              ["/buy-from-anywhere", "لصق رابط منتج"], ["/compare", "مقارنة"], ["/favorites", "المفضلة"],
              ...(user ? [["/my-requests", "متابعة الطلبات"], ["/profile", "حسابي"], ["/addresses", "عناويني"]] : [["/login", "دخول / تسجيل"]]),
              ...(user?.role === "admin" ? [["/admin", "لوحة الإدارة"]] : []),
            ].map(([href, label]) => (
              <Link key={href} href={href} className="block rounded-xl px-3.5 py-2.5 text-sm font-bold hover:bg-brand-soft">{label}</Link>
            ))}
          </nav>
        </>
      )}
    </header>
  );
}
