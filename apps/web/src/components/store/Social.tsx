"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { BadgeCheck, Camera, Heart, KeyRound, LogOut, Plus, Store, Trash2, UserRound, X } from "lucide-react";
import { api, ApiError, errMsg, toForm } from "@/lib/api";
import { addLocalToCart } from "@/lib/cart";
import { clearCompare, getCompareIds, removeCompare } from "@/lib/local";
import { cx, formatSyp } from "@/lib/format";
import { resetWishlist } from "@/lib/wishlist";
import { useAuth, useToast } from "@/components/providers";
import { EmptyState, Field, Img, Modal, PageLoader, Pagination, Stars, Switch, Tabs } from "@/components/ui";
import { ProductCard, ProductGridSkeleton } from "./ProductCard";

const NeedLogin = ({ redirect, text }: { redirect: string; text: string }) => (
  <div className="wrap py-10"><EmptyState icon="🔐" title={text} action={<Link href={`/login?redirect=${redirect}`} className="btn btn-primary">تسجيل الدخول</Link>} /></div>
);

/* ───────────────────────────── profile ───────────────────────────── */
const PRIVACY: [string, string][] = [
  ["order_notifications", "إشعارات الطلبات"], ["promo_notifications", "إشعارات العروض"], ["marketing_emails", "رسائل تسويقية بالإيميل"],
  ["marketing_sms", "رسائل تسويقية SMS"], ["show_reviews_public", "إظهار اسمي في تقييماتي"], ["share_activity", "مشاركة نشاطي لتحسين الاقتراحات"],
];

export function ProfileView() {
  const { user, ready, setUser, logout } = useAuth();
  const toast = useToast();
  const router = useRouter();
  const [f, setF] = useState<any>(null);
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [pw, setPw] = useState({ current_password: "", password: "", password_confirmation: "" });
  const [pwErr, setPwErr] = useState<Record<string, string>>({});
  const [otp, setOtp] = useState<{ channel: "phone" | "email"; dest: string; code: string; hint?: string } | null>(null);
  const file = useRef<HTMLInputElement>(null);

  useEffect(() => { if (user) setF({ name: user.name, email: user.email, phone: user.phone || "", locale: user.locale || "ar", preferred_currency: user.preferred_currency || "SYP", preferred_channel: user.preferred_channel || "both", privacy_settings: { ...(user.privacy_settings || {}) } }); }, [user?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!ready) return <PageLoader />;
  if (!user || !f) return <NeedLogin redirect="/profile" text="سجّلي دخولك لعرض حسابك" />;

  async function save(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setErrs({});
    try { const u = await api.put("/auth/profile", f); setUser(u); toast("تم حفظ بياناتك"); }
    catch (er) { if (er instanceof ApiError) setErrs(Object.fromEntries(Object.entries(er.errors).map(([k, v]) => [k, v[0]]))); toast(errMsg(er), "err"); } finally { setBusy(false); }
  }
  async function savePw(e: React.FormEvent) {
    e.preventDefault(); setPwErr({});
    try { await api.post("/auth/change-password", pw); toast("تم تغيير كلمة المرور"); setPw({ current_password: "", password: "", password_confirmation: "" }); }
    catch (er) { if (er instanceof ApiError) setPwErr(Object.fromEntries(Object.entries(er.errors).map(([k, v]) => [k, v[0]]))); else toast(errMsg(er), "err"); }
  }
  async function avatar(e: React.ChangeEvent<HTMLInputElement>) {
    const a = e.target.files?.[0]; if (!a) return;
    try { const r = await api.post("/auth/avatar", toForm({ avatar: a })); setUser(r.user); toast("تم تحديث الصورة"); } catch (er) { toast(errMsg(er), "err"); }
  }
  async function sendOtp(channel: "phone" | "email") {
    const dest = channel === "phone" ? user!.phone : user!.email;
    if (!dest) return toast("احفظي الرقم أولاً", "err");
    try { const r = await api.post("/auth/otp/send-auth", { channel, destination: dest, purpose: channel === "phone" ? "verify_phone" : "verify_email" }); setOtp({ channel, dest, code: "", hint: r.dev_code ? `رمز التطوير: ${r.dev_code}` : r.message }); }
    catch (er) { toast(errMsg(er), "err"); }
  }
  async function verify() {
    if (!otp) return;
    try { const r = await api.post("/auth/otp/verify-auth", { channel: otp.channel, destination: otp.dest, purpose: otp.channel === "phone" ? "verify_phone" : "verify_email", code: otp.code }); setUser(r.user); setOtp(null); toast("تم التحقق ✓"); }
    catch (er) { toast(errMsg(er), "err"); }
  }
  const set = (k: string, v: any) => setF((p: any) => ({ ...p, [k]: v }));
  const Verified = ({ ok, on }: { ok?: boolean; on: () => void }) => ok ? <span className="badge badge-ok"><BadgeCheck size={12} /> موثّق</span> : <button type="button" className="btn btn-soft btn-sm" onClick={on}>توثيق</button>;

  return (
    <div className="wrap max-w-3xl space-y-5 py-6">
      <header className="card flex items-center gap-4 !rounded-3xl bg-gradient-to-l from-brand-deep to-brand p-5 text-white">
        <button className="group relative size-20 shrink-0 overflow-hidden rounded-full border-4 border-white/40 bg-white/20" onClick={() => file.current?.click()} aria-label="تغيير الصورة">
          {user.avatar ? <Img src={user.avatar} alt="" className="size-full object-cover" /> : <UserRound className="m-auto size-full p-4" />}
          <span className="absolute inset-0 grid place-items-center bg-black/45 opacity-0 transition group-hover:opacity-100"><Camera size={20} /></span></button>
        <input ref={file} type="file" accept="image/*" hidden onChange={avatar} />
        <div className="min-w-0"><h1 className="truncate text-xl font-extrabold">{user.name}</h1><p className="truncate text-sm text-white/80">{user.email}</p><p className="mt-1 text-sm font-bold">رصيد المحفظة: {formatSyp(user.store_credit_syp)}</p></div>
        <button className="btn btn-sm ms-auto bg-white/15 text-white hover:bg-white/25" onClick={async () => { await logout(); resetWishlist(); router.push("/"); }}><LogOut size={15} /> خروج</button>
      </header>

      <nav className="grid grid-cols-2 gap-2 sm:grid-cols-4">{[["/my-requests", "📦 طلباتي"], ["/favorites", "💗 المفضلة"], ["/addresses", "📍 عناويني"], ["/returns", "↩️ المرتجعات"]].map(([h, l]) => <Link key={h} href={h} className="card p-3 text-center text-sm font-extrabold transition hover:shadow-pop">{l}</Link>)}</nav>

      <form onSubmit={save} className="card card-pad space-y-4">
        <h2 className="font-extrabold">البيانات الشخصية</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="الاسم" error={errs.name}><input className="input" value={f.name} onChange={(e) => set("name", e.target.value)} required /></Field>
          <Field label="الإيميل" error={errs.email}><div className="flex gap-2"><input className="input ltr text-start" type="email" value={f.email} onChange={(e) => set("email", e.target.value)} required /><Verified ok={user.email_verified} on={() => sendOtp("email")} /></div></Field>
          <Field label="رقم الموبايل" error={errs.phone}><div className="flex gap-2"><input className="input ltr text-start" value={f.phone} onChange={(e) => set("phone", e.target.value)} placeholder="09xxxxxxxx" /><Verified ok={user.phone_verified} on={() => sendOtp("phone")} /></div></Field>
          <Field label="القناة المفضلة"><select className="input" value={f.preferred_channel} onChange={(e) => set("preferred_channel", e.target.value)}><option value="both">الاثنين</option><option value="store">تسوق وصلة</option><option value="express">طلباتي (أكل ومشاوير)</option></select></Field>
          <Field label="اللغة"><select className="input" value={f.locale} onChange={(e) => set("locale", e.target.value)}><option value="ar">العربية</option><option value="en">English</option></select></Field>
          <Field label="عملة العرض"><select className="input" value={f.preferred_currency} onChange={(e) => set("preferred_currency", e.target.value)}><option value="SYP">ليرة سورية</option><option value="AED">درهم</option><option value="USD">دولار</option></select></Field>
        </div>
        <div className="space-y-2.5 border-t border-line pt-4"><h3 className="text-sm font-extrabold">الخصوصية والإشعارات</h3>{PRIVACY.map(([k, l]) => <div key={k}><Switch label={l} checked={!!f.privacy_settings[k]} onChange={(v) => set("privacy_settings", { ...f.privacy_settings, [k]: v })} /></div>)}</div>
        <button className="btn btn-primary" disabled={busy}>{busy ? "جاري الحفظ…" : "حفظ التغييرات"}</button>
      </form>

      <form onSubmit={savePw} className="card card-pad space-y-3">
        <h2 className="flex items-center gap-2 font-extrabold"><KeyRound size={18} className="text-brand" /> تغيير كلمة المرور</h2>
        <Field label="كلمة المرور الحالية" error={pwErr.current_password}><input className="input" type="password" autoComplete="current-password" value={pw.current_password} onChange={(e) => setPw({ ...pw, current_password: e.target.value })} required /></Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="الجديدة (8 أحرف على الأقل)" error={pwErr.password}><input className="input" type="password" autoComplete="new-password" value={pw.password} onChange={(e) => setPw({ ...pw, password: e.target.value })} required minLength={8} /></Field>
          <Field label="تأكيد الجديدة" error={pwErr.password_confirmation}><input className="input" type="password" autoComplete="new-password" value={pw.password_confirmation} onChange={(e) => setPw({ ...pw, password_confirmation: e.target.value })} required /></Field></div>
        <button className="btn btn-outline">تحديث كلمة المرور</button>
      </form>

      <Modal open={!!otp} onClose={() => setOtp(null)} title={otp?.channel === "phone" ? "توثيق رقم الموبايل" : "توثيق الإيميل"} size="sm" footer={<><button className="btn btn-ghost" onClick={() => setOtp(null)}>إلغاء</button><button className="btn btn-primary" onClick={verify}>تحقق</button></>}>
        <p className="mb-2 text-sm text-muted">أرسلنا رمزاً إلى <b className="ltr">{otp?.dest}</b></p>{otp?.hint && <p className="mb-2 rounded-lg bg-amber-50 p-2 text-xs font-bold text-amber-800">{otp.hint}</p>}
        <input className="input ltr text-center text-xl tracking-[.4em]" inputMode="numeric" maxLength={6} value={otp?.code || ""} onChange={(e) => setOtp((o) => o && { ...o, code: e.target.value })} autoFocus />
      </Modal>
    </div>
  );
}

/* ───────────────────────────── favorites ───────────────────────────── */
export function FavoritesView() {
  const { user, ready } = useAuth();
  const toast = useToast();
  const [tab, setTab] = useState<"items" | "stores">("items");
  const [lists, setLists] = useState<any[]>([]);
  const [lid, setLid] = useState<number | null>(null);
  const [items, setItems] = useState<any[] | null>(null);
  const [stores, setStores] = useState<any[]>([]);
  const [feed, setFeed] = useState<any[]>([]);
  const [newName, setNewName] = useState<string | null>(null);

  const loadLists = useCallback(async () => { const d = await api.get("/v1/wishlist/lists"); setLists(d.lists); setLid((c) => c ?? d.lists.find((l: any) => l.is_default)?.id ?? d.lists[0]?.id); }, []);
  useEffect(() => { if (ready && user) { loadLists().catch(() => {}); api.get("/v1/store-follows").then((d) => setStores(d.stores)).catch(() => {}); api.get("/v1/store-follows/feed").then((d) => setFeed(d.updates)).catch(() => {}); } }, [ready, user, loadLists]);
  const loadItems = useCallback(() => { if (lid) api.get("/v1/wishlist", { list_id: lid }).then((d) => setItems(d.items)).catch(() => setItems([])); }, [lid]);
  useEffect(() => { setItems(null); loadItems(); }, [loadItems]);

  if (!ready) return <PageLoader />;
  if (!user) return <NeedLogin redirect="/favorites" text="سجّلي دخولك لعرض مفضلتك" />;
  const cur = lists.find((l) => l.id === lid);

  async function remove(pid: number) { await api.delete(`/v1/wishlist/${pid}`, { list_id: lid }); resetWishlist(); loadItems(); loadLists(); }
  async function move(pid: number, to: number) { await api.post("/v1/wishlist/move", { product_id: pid, from_list_id: lid, to_list_id: to }); loadItems(); loadLists(); toast("تم النقل", "info"); }
  async function addCart(p: any) { try { await addLocalToCart({ product: p, quantity: 1, variant: p.default_variant_id ? { id: p.default_variant_id } : undefined }); toast("أُضيف للسلة"); } catch (e) { toast(errMsg(e), "err"); } }
  async function createList() { if (!newName?.trim()) return; try { const r = await api.post("/v1/wishlist/lists", { name: newName.trim() }); setNewName(null); await loadLists(); setLid(r.list.id); } catch (e) { toast(errMsg(e), "err"); } }
  async function delList() { if (!cur || cur.is_default || !confirm(`حذف قائمة "${cur.name}"؟`)) return; await api.delete(`/v1/wishlist/lists/${cur.id}`); setLid(null); await loadLists(); resetWishlist(); }

  return (
    <div className="wrap py-6">
      <h1 className="h-title mb-3 flex items-center gap-2"><Heart className="text-rose-500" fill="currentColor" /> المفضلة</h1>
      <Tabs className="mb-4" value={tab} onChange={setTab} items={[{ key: "items", label: "المنتجات" }, { key: "stores", label: "المتاجر المتابَعة", count: stores.length || undefined }]} />
      {tab === "items" ? <>
        <div className="mb-4 flex flex-wrap items-center gap-2">
          {lists.map((l) => <button key={l.id} className={cx("chip", lid === l.id && "chip-on")} onClick={() => setLid(l.id)}>{l.name} <span className="rounded-full bg-black/10 px-1.5 text-[10px]">{l.items_count}</span></button>)}
          {newName === null ? <button className="chip" onClick={() => setNewName("")}><Plus size={13} /> قائمة جديدة</button> :
            <span className="flex gap-1"><input autoFocus className="input !min-h-9 !w-40 !py-1" placeholder="اسم القائمة" value={newName} onChange={(e) => setNewName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && createList()} /><button className="btn btn-primary btn-sm" onClick={createList}>إضافة</button><button className="btn btn-ghost btn-sm" onClick={() => setNewName(null)}><X size={14} /></button></span>}
          {cur && !cur.is_default && <button className="btn btn-ghost btn-sm ms-auto !text-danger" onClick={delList}><Trash2 size={14} /> حذف القائمة</button>}
        </div>
        {!items ? <ProductGridSkeleton n={4} /> : !items.length ? <EmptyState icon="💗" title="القائمة فاضية" text="اضغطي القلب على أي منتج لحفظه هون." action={<Link href="/shop" className="btn btn-primary">تصفّحي المنتجات</Link>} /> : (
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4">{items.filter((w) => w.product).map((w) => {
            const p = w.product; return (
              <article key={w.id} className="card flex flex-col overflow-hidden">
                <Link href={p.url} className="relative block aspect-square bg-brand-tint"><Img src={p.image} alt={p.name} className="size-full object-cover" />{!p.in_stock && <span className="badge badge-bad absolute start-2 top-2">نفد</span>}</Link>
                <div className="flex flex-1 flex-col gap-2 p-3"><Link href={p.url} className="line-clamp-2 min-h-9 text-[13px] font-bold">{p.name}</Link>
                  <div className="mt-auto flex gap-1.5"><button className="btn btn-primary btn-sm flex-1" disabled={!p.in_stock} onClick={() => addCart(p)}>للسلة</button>
                    {lists.length > 1 && <select aria-label="نقل" className="input !min-h-9 !w-24 !px-1.5 !py-0 text-xs" value="" onChange={(e) => e.target.value && move(p.id, Number(e.target.value))}><option value="">نقل…</option>{lists.filter((l) => l.id !== lid).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select>}
                    <button className="btn btn-outline btn-sm" aria-label="إزالة" onClick={() => remove(p.id)}><Trash2 size={14} /></button></div></div>
              </article>); })}</div>)}
      </> : <>
        {feed.length > 0 && <section className="mb-4 space-y-2">{feed.map((u) => <Link key={u.vendor_id} href={u.url} className="flex items-center gap-2 rounded-2xl bg-brand-tint p-3 text-sm font-bold text-brand-strong ring-1 ring-brand/20">🆕 {u.message}</Link>)}</section>}
        {!stores.length ? <EmptyState icon="🏬" title="ما بتتابعي أي متجر بعد" text="افتحي صفحة أي متجر واضغطي متابعة لتوصلك منتجاته الجديدة." /> :
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{stores.map((s) => <Link key={s.id} href={s.url} className="card flex items-center gap-3 p-4 transition hover:shadow-pop"><Img src={s.logo} alt="" className="size-14 rounded-2xl object-cover" fallback="🏬" /><div className="min-w-0"><b className="block truncate">{s.store_name}</b><span className="text-xs text-muted line-clamp-1">{s.description}</span></div></Link>)}</div>}
      </>}
    </div>
  );
}

/* ───────────────────────────── compare ───────────────────────────── */
export function CompareView() {
  const sp = useSearchParams();
  const toast = useToast();
  const [data, setData] = useState<any>(null);
  const [ids, setIds] = useState<number[]>([]);
  useEffect(() => {
    const fromUrl = (sp.get("ids") || "").split(",").map(Number).filter(Boolean);
    const sync = () => setIds(fromUrl.length ? fromUrl : getCompareIds());
    sync(); window.addEventListener("wasla:compare-changed", sync);
    return () => window.removeEventListener("wasla:compare-changed", sync);
  }, [sp]);
  useEffect(() => {
    if (!ids.length) { setData({ products: [], rows: [] }); return; }
    api.get("/v1/catalog/compare", { ids: ids.join(",") }).then(setData).catch(() => setData({ products: [], rows: [] }));
  }, [ids]);
  if (!data) return <PageLoader />;
  if (data.products.length < 1) return <div className="wrap py-10"><EmptyState icon="⚖️" title="ما في منتجات للمقارنة" text="اضغطي أيقونة المقارنة على بطاقات المنتجات (لحد 3)." action={<Link href="/shop" className="btn btn-primary">تصفّحي المنتجات</Link>} /></div>;
  const best = (row: any) => { if (row.key !== "price" && row.key !== "sale_price") return -1; const nums = row.values.map((v: string) => Number(String(v).replace(/[^\d]/g, "")) || Infinity); const m = Math.min(...nums); return m === Infinity ? -1 : nums.indexOf(m); };
  return (
    <div className="wrap py-6">
      <div className="mb-4 flex items-center justify-between"><h1 className="h-title">مقارنة المنتجات</h1><button className="btn btn-ghost btn-sm" onClick={() => { clearCompare(); toast("تم المسح", "info"); }}>مسح الكل</button></div>
      <div className="overflow-x-auto rounded-3xl bg-white ring-1 ring-line">
        <table className="w-full min-w-[34rem] text-sm">
          <thead><tr><th className="w-32 bg-brand-tint p-3" />{data.products.map((p: any) => (
            <th key={p.id} className="relative min-w-44 p-3 align-top"><button aria-label="إزالة" className="absolute end-2 top-2 grid size-6 place-items-center rounded-full bg-slate-100 hover:bg-red-100" onClick={() => removeCompare(p.id)}><X size={13} /></button>
              <Link href={`/product/${p.id}`}><Img src={p.image} alt="" className="mx-auto size-28 rounded-2xl object-cover" /><span className="mt-2 line-clamp-2 block text-[13px] font-bold">{p.name}</span></Link><Stars value={p.rating || 0} /></th>))}</tr></thead>
          <tbody>{data.rows.map((r: any) => { const b = best(r); return (
            <tr key={r.key} className="border-t border-line"><th className="bg-brand-tint p-3 text-start text-xs font-extrabold text-brand-strong">{r.label}</th>{r.values.map((v: string, i: number) => <td key={i} className={cx("p-3 text-center", i === b && "bg-emerald-50 font-extrabold text-success")}>{v}</td>)}</tr>); })}</tbody>
        </table>
      </div>
    </div>
  );
}

/* ───────────────────────────── store page ───────────────────────────── */
export function StorePage({ id }: { id: string }) {
  const { user } = useAuth();
  const router = useRouter();
  const sp = useSearchParams();
  const toast = useToast();
  const [tab, setTab] = useState<"all" | "new" | "offers">((sp.get("tab") as any) || "all");
  const [page, setPage] = useState(1);
  const [d, setD] = useState<any>(null);
  const [following, setFollowing] = useState(false);
  const [followers, setFollowers] = useState(0);
  const [err, setErr] = useState(false);

  useEffect(() => { setD(null); api.get(`/v1/stores/${id}`, { tab, page }).then((x) => { setD(x); setFollowing(x.store.following); }).catch(() => setErr(true)); }, [id, tab, page]);
  useEffect(() => { api.get(`/v1/stores/${id}/follow-status`).then((x) => { setFollowers(x.followers_count); setFollowing(x.following); }).catch(() => {}); }, [id]);

  async function follow() {
    if (!user) return router.push(`/login?redirect=/stores/${id}`);
    try { if (following) { await api.delete(`/v1/stores/${id}/follow`); setFollowers((n) => n - 1); } else { await api.post(`/v1/stores/${id}/follow`); setFollowers((n) => n + 1); } setFollowing(!following); toast(following ? "ألغيتِ المتابعة" : "صرتِ تتابعين المتجر", "info"); } catch (e) { toast(errMsg(e), "err"); }
  }
  if (err) return <div className="wrap py-10"><EmptyState icon="🏬" title="المتجر غير موجود" action={<Link href="/shop" className="btn btn-primary">للمتجر</Link>} /></div>;
  if (!d) return <PageLoader />;
  const s = d.store;
  return (
    <div>
      <div className="relative h-40 bg-gradient-to-l from-brand-deep to-brand sm:h-56">{s.banner && <Img src={s.banner} alt="" className="size-full object-cover" />}<div className="absolute inset-0 bg-gradient-to-t from-black/40 to-transparent" /></div>
      <div className="wrap">
        <div className="-mt-10 flex flex-wrap items-end gap-4">
          <Img src={s.logo} alt={s.store_name} className="size-24 rounded-3xl border-4 border-white bg-white object-cover shadow-card" fallback="🏬" />
          <div className="min-w-0 flex-1 pb-1"><h1 className="flex items-center gap-2 text-2xl font-extrabold"><Store size={20} className="text-brand" /> {s.store_name}</h1><p className="text-sm text-muted">{followers} متابع · {d.products.meta.total} منتج</p></div>
          <button className={cx("btn", following ? "btn-outline" : "btn-primary")} onClick={follow}><Heart size={16} fill={following ? "currentColor" : "none"} /> {following ? "تتابعين" : "متابعة"}</button>
        </div>
        {s.description && <p className="mt-3 max-w-3xl text-sm leading-relaxed text-muted">{s.description}</p>}
        <Tabs className="my-4" value={tab} onChange={(t) => { setTab(t); setPage(1); }} items={[{ key: "all", label: "كل المنتجات" }, { key: "new", label: "الجديد", count: d.new_last_7_days || undefined }, { key: "offers", label: "العروض" }]} />
        {!d.products.data.length ? <EmptyState icon="🛍️" title="ما في منتجات هون حالياً" /> : <div className="grid grid-cols-2 gap-3 pb-6 md:grid-cols-3 lg:grid-cols-4">{d.products.data.map((p: any) => <ProductCard key={p.id} product={p} />)}</div>}
        <Pagination page={page} last={d.products.meta.last_page} onChange={setPage} />
      </div>
    </div>
  );
}

/* ───────────────────────────── my returns ───────────────────────────── */
export function ReturnsList() {
  const { user, ready } = useAuth();
  const [rows, setRows] = useState<any[] | null>(null);
  useEffect(() => { if (ready && user) api.get("/v1/return-exchange-requests").then((d) => setRows(d.data)).catch(() => setRows([])); }, [ready, user]);
  if (!ready) return <PageLoader />;
  if (!user) return <NeedLogin redirect="/returns" text="سجّلي دخولك لعرض طلبات الإرجاع" />;
  if (!rows) return <PageLoader />;
  return (
    <div className="wrap max-w-3xl py-6">
      <h1 className="h-title mb-4">طلبات الإرجاع والاستبدال</h1>
      {!rows.length ? <EmptyState icon="↩️" title="ما في طلبات إرجاع" text="بتقدري تطلبي إرجاع أو استبدال من صفحة تتبّع أي طلب تم تسليمه." action={<Link href="/my-requests" className="btn btn-primary">طلباتي</Link>} /> :
        <ul className="space-y-3">{rows.map((r) => (
          <li key={r.id} className="card card-pad space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2"><b>{r.type_label} #{r.id} · {r.product_name}</b><span className="badge badge-brand">{r.status_label}</span></div>
            <ol className="flex flex-wrap gap-x-4 gap-y-1 text-xs">{(r.track_timeline || []).map((s: any, i: number) => <li key={i} className={cx("font-bold", s.done || s.active ? "text-brand-strong" : "text-muted")}>{s.done ? "✓" : s.active ? "●" : "○"} {s.label}</li>)}</ol>
            {r.refund && r.refund.steps && <p className="text-xs font-bold text-muted">الاسترداد: {r.refund.label || r.refund.status_label}</p>}
            <div className="flex items-center justify-between text-xs text-muted"><span>طلب #{r.order_id}</span><Link href={r.track_url} className="btn btn-outline btn-sm">التفاصيل</Link></div>
          </li>))}</ul>}
    </div>
  );
}
