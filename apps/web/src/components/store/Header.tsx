"use client";

import { WaslaLogo } from "@/components/Logo";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState, useRef } from "react";
import { Bell, Camera, ChevronDown, Heart, LogOut, Menu, Package, Search, ShoppingBag, User, UserCog, X, MapPin, UtensilsCrossed } from "lucide-react";
import { useAuth, useCart } from "@/components/providers";
import { useOutsideClick } from "@/components/ui";
import { useChannel } from "@/lib/useChannel";
import { cx } from "@/lib/format";
import { queueImageSearch } from "@/lib/imageSearch";
import { api } from "@/lib/api";

function SearchBox({ channel, className }: { channel: "store" | "express"; className?: string }) {
  const router = useRouter();
  const params = useSearchParams();
  const [q, setQ] = useState(params.get("q") || "");
  useEffect(() => setQ(params.get("q") || ""), [params]);
  const target = channel === "express" ? "/express" : "/";
  const fileRef = useRef<HTMLInputElement>(null);
  const onFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    queueImageSearch(f);
    if (window.location.pathname !== "/") router.push("/#wasla-products");
  };
  return (
    <form
      role="search"
      className={cx("group flex h-11 min-w-0 flex-1 items-center overflow-hidden rounded-full bg-white shadow-[0_8px_20px_-12px_rgba(0,0,0,.45)] transition focus-within:shadow-[0_0_0_4px_rgba(255,201,51,.45)]", className)}
      onSubmit={(e) => {
        e.preventDefault();
        router.push(q.trim() ? `${target}?q=${encodeURIComponent(q.trim())}` : target);
      }}
    >
      <Search size={18} className="ms-4 shrink-0 text-muted group-focus-within:text-brand" />
      <input
        type="search" value={q} onChange={(e) => setQ(e.target.value)} aria-label="بحث"
        placeholder={channel === "express" ? "ابحث عن مطعم أو طبق…" : "ابحثي عن فستان، بيجامة، براند…"}
        className="h-full min-w-0 flex-1 bg-transparent px-3 text-sm text-ink outline-none placeholder:text-muted/80"
      />
      {channel !== "express" && <input ref={fileRef} type="file" accept="image/*" hidden onChange={onFile} />}
      {channel !== "express" && <button type="button" onClick={() => fileRef.current?.click()} aria-label="ابحثي بصورة" title="ابحثي بصورة" className="grid size-9 shrink-0 place-items-center rounded-full text-brand hover:bg-brand-tint"><Camera size={18} /></button>}
      <button type="submit" className="me-1 hidden h-9 shrink-0 rounded-full bg-gold px-5 text-xs font-extrabold text-brand-deep transition hover:bg-gold-strong sm:block">بحث</button>
    </form>
  );
}

function IconLink({ href, label, icon, badge, active }: { href: string; label: string; icon: React.ReactNode; badge?: number; active?: boolean }) {
  return (
    <Link href={href} aria-label={label} title={label} className={cx("relative grid size-11 place-items-center rounded-full text-white transition hover:bg-white/15", active && "bg-white/15 text-gold")}>
      {icon}
      {!!badge && <em className="absolute end-0.5 top-0.5 grid min-w-[1.15rem] place-items-center rounded-full bg-gold px-1 text-[10px] font-extrabold not-italic leading-[1.15rem] text-brand-deep ring-2 ring-[var(--brand)]">{badge}</em>}
    </Link>
  );
}

function AccountMenu({ channel }: { channel: "store" | "express" }) {
  const { user, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const ref = useOutsideClick<HTMLDivElement>(() => setOpen(false));
  const router = useRouter();
  if (!user)
    return <Link href="/login" className="flex h-10 items-center gap-2 rounded-full bg-gold px-5 text-sm font-extrabold text-brand-deep transition hover:bg-gold-strong"><User size={18} /> دخول</Link>;
  const item = "flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-bold text-ink hover:bg-brand-soft";
  return (
    <div className="relative" ref={ref}>
      <button onClick={() => setOpen((v) => !v)} aria-expanded={open} className="flex items-center gap-2 rounded-full bg-white/15 py-1 ps-1 pe-3 text-white transition hover:bg-white/25">
        <span className="grid size-8 place-items-center rounded-full bg-brand-deep text-sm font-extrabold text-gold">{user.name?.[0] || "و"}</span>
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
      <button onClick={() => setOpen((v) => !v)} aria-label="الإشعارات" className="relative grid size-11 place-items-center rounded-full text-white hover:bg-white/15">
        <Bell size={21} strokeWidth={1.7} />
        {data.unread_count > 0 && <span className="absolute end-2 top-2 size-2.5 rounded-full bg-gold ring-2 ring-[var(--brand)]" />}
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

const ANNOUNCE = [
  "توصيل لكل المحافظات السورية",
  "كود WASLA10 — خصم 10% على أول طلب",
  "ادفعي بشام كاش أو الهرم أو الفؤاد",
  "إرجاع واستبدال خلال 7 أيام",
  "اطلبي من شي إن وتيمو ونون بالليرة",
];

function AnnounceBar() {
  const row = ANNOUNCE.map((t) => (
    <span key={t} className="flex items-center gap-6 px-6"><span className="text-brand">✦</span>{t}</span>
  ));
  return (
    <div className="overflow-hidden bg-gold text-[12.5px] font-extrabold text-brand-deep" aria-label="عروض وصلة">
      <div className="marquee h-8 items-center whitespace-nowrap">{row}{row}</div>
    </div>
  );
}

function CategoryNav({ path }: { path: string }) {
  const [cats, setCats] = useState<any[]>([]);
  useEffect(() => {
    // فقط الفئات اللي فيها منتجات (بنفسها أو بفئة فرعية)
    (async () => {
      try {
        const all: any[] = (await api.get("/categories")) || [];
        const top = all.filter((c) => !c.parent_id);
        const ok = await Promise.all(top.map(async (c) => {
          const total = async (k: string, id: number) => Number((await api.get("/v1/catalog", { [k]: id, per_page: 1 }))?.meta?.total || 0);
          if (await total("category_id", c.id).catch(() => 0)) return c;
          for (const ch of all.filter((x) => x.parent_id === c.id)) if (await total("subcategory_id", ch.id).catch(() => 0)) return c;
          return null;
        }));
        setCats(ok.filter(Boolean).slice(0, 6));
      } catch { /* ignore */ }
    })();
  }, []);
  const link = (href: string, label: string, on: boolean) => (
    <Link key={href} href={href} className={cx("relative py-3 text-[13.5px] font-bold transition hover:text-gold", on ? "text-gold" : "text-white/90",
      "after:absolute after:inset-x-0 after:bottom-0 after:h-[3px] after:origin-center after:rounded-full after:bg-gold after:transition after:content-['']", on ? "after:scale-x-100" : "after:scale-x-0 hover:after:scale-x-100")}>{label}</Link>
  );
  return (
    <nav aria-label="الأقسام" className="hidden bg-brand-deep lg:block">
      <div className="wrap flex items-center gap-7">
        {link("/", "الرئيسية", path === "/")}
        {link("/?section=new", "وصل حديثاً", false)}
        {cats.map((c) => link(`/?category_id=${c.id}`, c.name, false))}
        <Link href="/?section=offers#wasla-products" className="rounded-full bg-gold px-3.5 py-1 text-[13px] font-extrabold text-brand-deep transition hover:bg-gold-strong">العروض</Link>
        {link("/browse", "تسوق عالمي", path.startsWith("/browse"))}
        <Link href="/express" className="ms-auto flex items-center gap-1.5 rounded-full bg-white/10 px-3.5 py-1 text-[13px] font-extrabold text-white hover:bg-white/20"><UtensilsCrossed size={15} /> طلباتي — أكل وتوصيل</Link>
      </div>
    </nav>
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
    <header className="sticky top-0 z-50 text-white shadow-[0_14px_30px_-22px_rgba(0,40,46,.8)]" style={{ background: "linear-gradient(135deg, var(--brand) 0%, var(--brand-strong) 100%)" }}>
      <AnnounceBar />
      <div className="wrap flex items-center gap-3 py-2.5 lg:gap-8 lg:py-3">
        <button onClick={() => setMenu((v) => !v)} aria-label={menu ? "إغلاق القائمة" : "فتح القائمة"} aria-expanded={menu} className="grid size-10 place-items-center rounded-full hover:bg-white/15 lg:hidden">
          {menu ? <X size={22} /> : <Menu size={22} />}
        </button>
        <Link href={express ? "/express" : "/"} aria-label="وصلة — الرئيسية" className="shrink-0">
          <WaslaLogo tone="light" ring markClass="h-11 w-11 sm:h-14 sm:w-14" textClass="text-[1.6rem] sm:text-[2rem]" />
        </Link>

        <Suspense fallback={<div className="hidden h-11 flex-1 lg:block" />}>
          <SearchBox channel={channel} className="mx-auto hidden max-w-2xl lg:flex" />
        </Suspense>

        <nav className="ms-auto flex items-center gap-0.5 lg:ms-0" aria-label="أدوات">
          <div className="hidden lg:block"><Notifications /></div>
          <div className="hidden sm:block"><IconLink href="/favorites" label="المفضلة" icon={<Heart size={21} strokeWidth={1.7} />} active={path.startsWith("/favorites")} /></div>
          <IconLink href="/cart" label="السلة" icon={<ShoppingBag size={21} strokeWidth={1.7} />} badge={count} active={path.startsWith("/cart")} />
          <div className="ms-1 hidden lg:block"><AccountMenu channel={channel} /></div>
          <div className="lg:hidden"><IconLink href={user ? "/profile" : "/login"} label="حسابي" icon={<User size={21} strokeWidth={1.7} />} /></div>
        </nav>
      </div>

      <div className="wrap pb-2.5 lg:hidden">
        <Suspense fallback={<div className="h-11" />}><SearchBox channel={channel} /></Suspense>
      </div>

      {!express && <CategoryNav path={path} />}

      {menu && (
        <>
          <button aria-label="إغلاق" className="fixed inset-0 z-40 bg-black/40 lg:hidden" onClick={() => setMenu(false)} />
          <nav className="absolute inset-x-3 top-full z-50 animate-pop rounded-3xl border border-line bg-white p-2 text-ink shadow-pop lg:hidden">
            <p className="px-3 py-1.5 text-xs font-extrabold text-muted">روابط سريعة</p>
            {[
              ["/", "الرئيسية"], ["/?section=new", "وصل حديثاً"], ["/?section=offers", "العروض"], ["/browse", "تسوق شي إن والعالمي"],
              ["/express", "طلباتي — أكل وتوصيل"], ["/express/errand", "مشوار وشحن"], ["/buy-from-anywhere", "لصق رابط منتج"], ["/favorites", "المفضلة"],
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
