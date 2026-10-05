"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  BarChart3, Bell, BookOpen, Boxes, ChevronsRight, CircleDollarSign, FileQuestion, Globe, LayoutDashboard, Link2, LogOut, Menu, MessageCircle, MessagesSquare,
  Package, PackageCheck, Percent, RotateCcw, Settings, ShoppingBag, Star, Store, Tags, Truck, UserCog, Users, UtensilsCrossed, Volume2, VolumeX, X, Mail, Layers, Bike,
} from "lucide-react";
import { api } from "@/lib/api";
import { cx } from "@/lib/format";
import { useAuth } from "@/components/providers";
import { PageLoader } from "@/components/ui";

type Item = { href: string; label: string; icon: React.ComponentType<{ size?: number }> };
const NAV: { title: string; items: Item[] }[] = [
  { title: "نظرة عامة", items: [{ href: "/admin", label: "لوحة التحكم", icon: LayoutDashboard }] },
  { title: "المبيعات", items: [
    { href: "/admin/orders", label: "كل الطلبات", icon: Package }, { href: "/admin/orders/local", label: "طلبات المتجر", icon: ShoppingBag },
    { href: "/admin/purchase-requests", label: "طلبات الشراء الخارجي", icon: Globe }, { href: "/admin/procurement-batches", label: "دفعات الشراء", icon: Boxes },
    { href: "/admin/returns", label: "الإرجاع والاستبدال", icon: RotateCcw }, { href: "/admin/exchange-rate", label: "سعر الصرف والرسوم", icon: CircleDollarSign } ] },
  { title: "الكتالوج", items: [
    { href: "/admin/products", label: "المنتجات", icon: Layers }, { href: "/admin/categories", label: "التصنيفات", icon: Tags }, { href: "/admin/brands", label: "البراندات", icon: BookOpen },
    { href: "/admin/vendors", label: "المتاجر", icon: Store }, { href: "/admin/attributes", label: "الخصائص", icon: BarChart3 }, { href: "/admin/collections", label: "المجموعات", icon: Layers },
    { href: "/admin/external-platforms", label: "المنصات العالمية", icon: Link2 }, { href: "/admin/coupons", label: "الكوبونات", icon: Percent } ] },
  { title: "طلباتي (Express)", items: [
    { href: "/admin/express/orders", label: "طلبات الطعام", icon: UtensilsCrossed }, { href: "/admin/express/categories", label: "تصنيفات", icon: Tags },
    { href: "/admin/express/stores", label: "المتاجر والمطاعم", icon: Store }, { href: "/admin/express/items", label: "الأطباق والمنتجات", icon: UtensilsCrossed },
    { href: "/admin/express/pricing", label: "تسعير المشاوير", icon: CircleDollarSign }, { href: "/admin/errands", label: "طلبات المشاوير", icon: Bike } ] },
  { title: "المجتمع", items: [
    { href: "/admin/reviews", label: "التقييمات", icon: Star }, { href: "/admin/questions", label: "أسئلة وأجوبة", icon: FileQuestion }, { href: "/admin/users", label: "المستخدمون", icon: Users } ] },
  { title: "واتساب والنظام", items: [
    { href: "/admin/whatsapp-groups", label: "مجموعات واتساب", icon: MessageCircle }, { href: "/admin/whatsapp-messages", label: "قوالب الرسائل", icon: MessagesSquare },
    { href: "/admin/outbox", label: "صندوق الرسائل الصادرة", icon: Mail }, { href: "/admin/settings", label: "إعدادات المتجر", icon: Settings } ] },
];

function beep() {
  try {
    const AC = window.AudioContext || (window as any).webkitAudioContext;
    const ctx = new AC();
    [660, 880].forEach((f, i) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.value = f; o.connect(g); g.connect(ctx.destination);
      g.gain.setValueAtTime(0.0001, ctx.currentTime + i * 0.18); g.gain.exponentialRampToValueAtTime(0.25, ctx.currentTime + i * 0.18 + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + i * 0.18 + 0.16);
      o.start(ctx.currentTime + i * 0.18); o.stop(ctx.currentTime + i * 0.18 + 0.18);
    });
  } catch { /* autoplay blocked */ }
}

function Alerts() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<{ unread_count: number; unread: any[] }>({ unread_count: 0, unread: [] });
  const [sound, setSound] = useState(true);
  const last = useRef<number | null>(null);
  const soundRef = useRef(true);
  useEffect(() => { try { const s = localStorage.getItem("wasla_admin_sound"); if (s === "0") { setSound(false); soundRef.current = false; } } catch { /* ignore */ } }, []);

  const poll = useCallback(async () => {
    try {
      const d = await api.get("/admin/notifications/poll", { after_id: last.current ?? 0 });
      setData({ unread_count: d.unread_count, unread: d.unread });
      if (last.current !== null && d.fresh.length) {
        if (soundRef.current) {
          beep();
          const say = d.fresh[0].speak_text;
          if (say && "speechSynthesis" in window) { const u = new SpeechSynthesisUtterance(say); u.lang = "ar"; window.speechSynthesis.speak(u); }
        }
      }
      last.current = d.latest_id;
    } catch { /* ignore */ }
  }, []);
  useEffect(() => { poll(); const t = setInterval(poll, 15000); return () => clearInterval(t); }, [poll]);

  return (
    <div className="relative flex items-center gap-1">
      <button className="btn btn-ghost btn-sm !px-2" aria-label="الصوت" onClick={() => { const n = !sound; setSound(n); soundRef.current = n; try { localStorage.setItem("wasla_admin_sound", n ? "1" : "0"); } catch { /* ignore */ } if (n) beep(); }}>{sound ? <Volume2 size={18} /> : <VolumeX size={18} />}</button>
      <button className="btn btn-ghost btn-sm relative !px-2" aria-label="الإشعارات" onClick={() => setOpen(!open)}><Bell size={18} />{data.unread_count > 0 && <span className="absolute -end-0.5 -top-0.5 grid min-w-4 place-items-center rounded-full bg-red-600 px-1 text-[10px] font-extrabold text-white">{data.unread_count}</span>}</button>
      {open && <>
        <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
        <div className="absolute end-0 top-11 z-50 w-80 max-w-[90vw] overflow-hidden rounded-2xl bg-white shadow-pop ring-1 ring-line">
          <div className="flex items-center justify-between border-b border-line px-4 py-2.5"><b className="text-sm">إشعارات الإدارة</b>{data.unread_count > 0 && <button className="text-xs font-bold text-brand" onClick={() => api.post("/admin/notifications/read-all").then(poll)}>قراءة الكل</button>}</div>
          <ul className="max-h-96 divide-y divide-line/70 overflow-y-auto">{!data.unread.length && <li className="p-6 text-center text-sm text-muted">لا توجد إشعارات جديدة</li>}
            {data.unread.map((a) => <li key={a.id}><button className="block w-full px-4 py-3 text-start hover:bg-brand-tint" onClick={() => { api.post(`/admin/notifications/${a.id}/read`).then(poll); setOpen(false); if (a.action_url) router.push(a.action_url); }}><b className="block text-sm">{a.title}</b><span className="text-xs text-muted">{a.body}</span></button></li>)}</ul>
        </div></>}
    </div>
  );
}

export function AdminShell({ children }: { children: React.ReactNode }) {
  const { user, ready, isAdmin, logout } = useAuth();
  const path = usePathname() || "/admin";
  const router = useRouter();
  const [nav, setNav] = useState(false);
  useEffect(() => { if (ready && !user) router.replace("/login?redirect=/admin"); }, [ready, user, router]);
  useEffect(() => setNav(false), [path]);
  if (!ready || !user) return <PageLoader />;
  if (!isAdmin) return (
    <div className="grid min-h-screen place-items-center p-6"><div className="card card-pad max-w-sm space-y-3 text-center"><div className="text-5xl">⛔</div><h1 className="text-lg font-extrabold">لوحة الإدارة للمشرفين فقط</h1><p className="text-sm text-muted">حسابك ({user.email}) لا يملك صلاحية الدخول.</p><Link href="/" className="btn btn-primary">العودة للمتجر</Link></div></div>
  );
  const active = (h: string) => (h === "/admin" ? path === "/admin" : path === h || path.startsWith(h + "/")) && !NAV.flatMap((g) => g.items).some((o) => o.href !== h && o.href.startsWith(h + "/") && (path === o.href || path.startsWith(o.href + "/")));

  const side = (
    <nav className="flex h-full flex-col gap-4 overflow-y-auto p-3">
      <Link href="/admin" className="flex items-center gap-2 px-2 py-1"><span className="grid size-9 place-items-center rounded-xl bg-white/15 font-extrabold">و</span><span><b className="block leading-tight">وصلة</b><small className="text-xs text-white/70">لوحة الإدارة</small></span></Link>
      {NAV.map((g) => (
        <div key={g.title}><p className="px-2 pb-1 text-[11px] font-extrabold tracking-wide text-white/50">{g.title}</p>
          <ul className="space-y-0.5">{g.items.map((i) => { const I = i.icon; const on = active(i.href); return (
            <li key={i.href}><Link href={i.href} className={cx("flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-bold transition", on ? "bg-white text-brand-strong shadow" : "text-white/85 hover:bg-white/10")}><I size={17} />{i.label}</Link></li>); })}</ul></div>))}
      <div className="mt-auto space-y-1 border-t border-white/15 pt-3">
        <Link href="/" className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-bold text-white/85 hover:bg-white/10"><ChevronsRight size={17} /> عرض المتجر</Link>
        <button className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-bold text-white/85 hover:bg-white/10" onClick={async () => { await logout(); router.push("/login"); }}><LogOut size={17} /> تسجيل الخروج</button>
      </div>
    </nav>
  );

  return (
    <div className="min-h-screen bg-brand-tint/60 lg:flex">
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 bg-brand-deep text-white lg:block">{side}</aside>
      {nav && <div className="fixed inset-0 z-50 lg:hidden"><div className="absolute inset-0 bg-black/50" onClick={() => setNav(false)} /><aside className="absolute inset-y-0 start-0 w-72 max-w-[85vw] bg-brand-deep text-white"><button className="absolute end-2 top-2 p-2" onClick={() => setNav(false)} aria-label="إغلاق"><X size={20} /></button>{side}</aside></div>}
      <div className="min-w-0 flex-1">
        <header className="sticky top-0 z-30 flex items-center gap-2 border-b border-line bg-white/90 px-4 py-2.5 backdrop-blur">
          <button className="btn btn-ghost btn-sm !px-2 lg:hidden" onClick={() => setNav(true)} aria-label="القائمة"><Menu size={20} /></button>
          <span className="text-sm font-extrabold text-muted">لوحة الإدارة</span>
          <span className="ms-auto flex items-center gap-2"><Alerts /><span className="hidden items-center gap-2 text-sm font-bold sm:flex"><UserCog size={16} className="text-brand" />{user.name}</span></span>
        </header>
        <main className="p-4 sm:p-6">{children}</main>
      </div>
    </div>
  );
}
