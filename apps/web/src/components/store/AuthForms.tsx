"use client";

import { WaslaLogo, WaslaMark } from "@/components/Logo";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { Eye, EyeOff, KeyRound, Mail, ShieldCheck, Sparkles, Truck } from "lucide-react";
import { ApiError, api } from "@/lib/api";
import { homeForChannel, rememberChannel } from "@/lib/local";
import { resetWishlist } from "@/lib/wishlist";
import { useAuth, useConfig } from "@/components/providers";
import { Field } from "@/components/ui";
import { cx } from "@/lib/format";

function AuthShell({ title, subtitle, children, footer }: { title: string; subtitle?: string; children: React.ReactNode; footer?: React.ReactNode }) {
  return (
    <div className="wrap grid min-h-[70vh] items-center gap-8 py-8 lg:grid-cols-2 lg:py-14">
      <aside className="relative hidden overflow-hidden rounded-[2rem] bg-gradient-to-br from-brand to-brand-deep p-10 text-white lg:block">
        <span className="absolute -start-20 -top-24 size-72 rounded-full bg-white/10" />
        <span className="absolute -bottom-24 -end-16 size-72 rounded-full bg-white/10" />
        <div className="relative">
          <WaslaLogo markClass="h-11" textClass="text-3xl" />
          <h2 className="mt-8 text-3xl font-extrabold leading-snug">متاجر كثيرة…<br /><span className="text-amber-300">وصلة واحدة</span></h2>
          <ul className="mt-8 space-y-4 text-sm text-white/90">
            {[[Sparkles, "منتجات محلية وشي إن والمتاجر العالمية بمكان واحد"], [Truck, "توصيل لكل المحافظات وتتبع حي لطلبك"], [ShieldCheck, "دفع آمن بشام كاش والهرم والفؤاد"], [KeyRound, "رصيد ومكافآت على كل تقييم"]].map(([I, t]: any) => (
              <li key={t} className="flex items-center gap-3"><span className="grid size-9 place-items-center rounded-xl bg-white/15"><I size={18} /></span>{t}</li>
            ))}
          </ul>
        </div>
      </aside>
      <div className="card mx-auto w-full max-w-md !rounded-[2rem] p-6 sm:p-8">
        <WaslaMark className="mx-auto h-14 text-brand lg:hidden" />
        <h1 className="mt-2 text-center text-2xl font-extrabold lg:mt-0 lg:text-start">{title}</h1>
        {subtitle && <p className="mb-5 mt-1 text-center text-sm text-muted lg:text-start">{subtitle}</p>}
        {children}
        {footer && <p className="mt-6 text-center text-sm text-muted">{footer}</p>}
      </div>
    </div>
  );
}

function PasswordInput({ value, onChange, autoComplete, invalid }: { value: string; onChange: (v: string) => void; autoComplete: string; invalid?: boolean }) {
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <input className={cx("input !pe-11", invalid && "is-invalid")} type={show ? "text" : "password"} required minLength={8} autoComplete={autoComplete} value={value} onChange={(e) => onChange(e.target.value)} />
      <button type="button" onClick={() => setShow(!show)} aria-label={show ? "إخفاء" : "إظهار"} className="absolute end-3 top-1/2 -translate-y-1/2 text-muted">{show ? <EyeOff size={18} /> : <Eye size={18} />}</button>
    </div>
  );
}

function useFinish() {
  const { login } = useAuth();
  const router = useRouter();
  const sp = useSearchParams();
  const redirect = sp.get("redirect") || "/";
  return (data: any) => {
    resetWishlist();
    login(data.token, data.user);
    const ch = data.user?.preferred_channel;
    if (ch === "express" || ch === "store") rememberChannel(ch);
    router.replace(homeForChannel(data.user, redirect));
  };
}

function Err({ text }: { text: string }) {
  return text ? <p role="alert" className="mt-3 rounded-xl bg-red-50 px-3.5 py-2.5 text-sm font-bold text-danger">{text}</p> : null;
}

function VerifyBox({ email, devCode, onDone, setDev }: { email: string; devCode: string; onDone: (d: any) => void; setDev: (c: string) => void }) {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [info, setInfo] = useState("");
  return (
    <form className="mt-5 space-y-3 rounded-2xl bg-brand-tint p-4" onSubmit={async (e) => {
      e.preventDefault(); setBusy(true); setErr("");
      try { onDone(await api.post("/auth/register/verify", { email, code })); } catch (x) { setErr(x instanceof ApiError ? x.flat : "رمز غير صحيح."); } finally { setBusy(false); }
    }}>
      <p className="flex items-start gap-2 text-sm font-bold"><Mail size={18} className="mt-0.5 shrink-0 text-brand" /> أرسلنا رمز التأكيد إلى <span className="ltr font-extrabold">{email}</span></p>
      <Field label="رمز التأكيد"><input className="input text-center text-lg font-extrabold tracking-[0.4em]" inputMode="numeric" maxLength={6} required placeholder="••••••" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} /></Field>
      {devCode && <p className="rounded-lg bg-amber-100 px-3 py-1.5 text-xs font-extrabold text-amber-900">وضع التجربة — الرمز: <span className="ltr tracking-widest">{devCode}</span></p>}
      <button className="btn btn-primary btn-block" disabled={busy || code.length < 4}>{busy ? "جاري التأكيد…" : "تأكيد البريد والدخول"}</button>
      <button type="button" className="btn btn-ghost btn-block btn-sm" onClick={async () => { try { const r = await api.post("/auth/register/resend-otp", { email }); if (r.otp?.dev_code) setDev(r.otp.dev_code); setInfo(r.message || "تم الإرسال."); } catch { /* ignore */ } }}>إعادة إرسال الرمز</button>
      {info && <p className="text-xs font-bold text-success">{info}</p>}<Err text={err} />
    </form>
  );
}

export function LoginForm() {
  const sp = useSearchParams();
  const redirect = sp.get("redirect") || "/";
  const finish = useFinish();
  const cfg = useConfig();
  const [mode, setMode] = useState<"password" | "otp">("password");
  const [form, setForm] = useState({ email: "", password: "" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [verifyEmail, setVerifyEmail] = useState("");
  const [dev, setDev] = useState("");
  const [otp, setOtp] = useState({ channel: "email", dest: "", code: "", sent: false });

  async function pwLogin(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setErr(""); setVerifyEmail("");
    try { finish(await api.post("/auth/login", form)); } catch (x) {
      if (x instanceof ApiError && x.data?.code === "email_not_verified") { setVerifyEmail(x.data.email || form.email); setDev(x.data.otp?.dev_code || ""); setErr(x.data.message); }
      else setErr(x instanceof ApiError ? x.message : "تعذّر تسجيل الدخول.");
    } finally { setBusy(false); }
  }
  async function otpSubmit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setErr("");
    try {
      if (!otp.sent) { const r = await api.post("/auth/otp/send", { channel: otp.channel, destination: otp.dest, purpose: "login" }); setDev(r.dev_code || ""); setOtp({ ...otp, sent: true }); }
      else finish(await api.post("/auth/otp/verify", { channel: otp.channel, destination: otp.dest, purpose: "login", code: otp.code }));
    } catch (x) { setErr(x instanceof ApiError ? x.flat : "تعذّر إتمام العملية."); } finally { setBusy(false); }
  }
  const demo = (email: string) => setForm({ email, password: "password" });

  return (
    <AuthShell title="مرحباً بعودتك" subtitle="سجّلي الدخول لمتابعة التسوق والطلبات." footer={<>ما عندك حساب؟ <Link className="font-extrabold text-brand" href={`/register?redirect=${encodeURIComponent(redirect)}`}>إنشاء حساب</Link></>}>
      <div className="mb-4 grid grid-cols-2 rounded-xl bg-brand-soft p-1 text-sm font-extrabold">
        {(["password", "otp"] as const).map((m) => <button key={m} type="button" onClick={() => { setMode(m); setErr(""); }} className={cx("rounded-lg py-2 transition", mode === m ? "bg-white text-brand-strong shadow" : "text-muted")}>{m === "password" ? "كلمة المرور" : "رمز OTP"}</button>)}
      </div>
      {mode === "password" ? (
        <form onSubmit={pwLogin} className="space-y-3.5">
          <Field label="البريد الإلكتروني"><input className="input ltr text-start" type="email" required autoComplete="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></Field>
          <Field label="كلمة المرور"><PasswordInput value={form.password} onChange={(v) => setForm({ ...form, password: v })} autoComplete="current-password" /></Field>
          <div className="text-end"><Link href="/forgot-password" className="text-xs font-extrabold text-brand">نسيت كلمة المرور؟</Link></div>
          <button className="btn btn-primary btn-lg btn-block" disabled={busy}>{busy ? "جاري الدخول…" : "دخول"}</button>
        </form>
      ) : (
        <form onSubmit={otpSubmit} className="space-y-3.5">
          <div className="grid grid-cols-2 gap-2">{[["email", "البريد"], ["phone", "الهاتف"]].map(([k, l]) => <button type="button" key={k} onClick={() => setOtp({ ...otp, channel: k, sent: false })} className={cx("chip justify-center", otp.channel === k && "chip-on")}>{l}</button>)}</div>
          <Field label={otp.channel === "email" ? "البريد" : "رقم الهاتف"}><input className="input ltr text-start" type={otp.channel === "email" ? "email" : "tel"} required value={otp.dest} onChange={(e) => setOtp({ ...otp, dest: e.target.value })} placeholder={otp.channel === "email" ? "you@email.com" : "09xxxxxxxx"} /></Field>
          {otp.sent && <Field label="رمز التحقق"><input className="input text-center text-lg font-extrabold tracking-[0.4em]" inputMode="numeric" maxLength={6} required value={otp.code} onChange={(e) => setOtp({ ...otp, code: e.target.value.replace(/\D/g, "") })} /></Field>}
          {otp.sent && dev && <p className="rounded-lg bg-amber-100 px-3 py-1.5 text-xs font-extrabold text-amber-900">وضع التجربة — الرمز: <span className="ltr tracking-widest">{dev}</span></p>}
          <button className="btn btn-primary btn-lg btn-block" disabled={busy}>{busy ? "…" : otp.sent ? "تأكيد الدخول" : "إرسال الرمز"}</button>
        </form>
      )}
      <Err text={err} />
      {verifyEmail && <VerifyBox email={verifyEmail} devCode={dev} setDev={setDev} onDone={finish} />}
      {(cfg.auth.google || cfg.auth.apple) && (
        <div className="mt-5 space-y-2"><div className="divider !my-3" />{cfg.auth.google && <button className="btn btn-outline btn-block">المتابعة عبر Google</button>}{cfg.auth.apple && <button className="btn btn-outline btn-block">المتابعة عبر Apple</button>}</div>
      )}
      <div className="mt-5 rounded-2xl border border-dashed border-line bg-brand-tint p-3 text-xs">
        <p className="mb-2 font-extrabold text-muted">حسابات تجريبية (كلمة المرور: password)</p>
        <div className="flex flex-wrap gap-1.5">{[["customer@wasla.test", "زبونة"], ["admin@wasla.test", "إدارة"], ["driver@wasla.test", "مندوبة"]].map(([e, l]) => <button key={e} type="button" className="chip !min-h-8 !py-1" onClick={() => { setMode("password"); demo(e); }}>{l}</button>)}</div>
      </div>
    </AuthShell>
  );
}

export function RegisterForm() {
  const sp = useSearchParams();
  const redirect = sp.get("redirect") || "/";
  const finish = useFinish();
  const [form, setForm] = useState({ name: "", email: "", phone: "", password: "", password_confirmation: "", preferred_channel: "both" });
  const [step, setStep] = useState<"form" | "verify">("form");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [fe, setFe] = useState<Record<string, string[]>>({});
  const [dev, setDev] = useState("");
  const set = (k: string, v: string) => setForm((f) => ({ ...f, [k]: v }));
  return (
    <AuthShell title={step === "form" ? "إنشاء حساب" : "تأكيد البريد"} subtitle={step === "form" ? "انضمّي لوصلة وابدئي التسوق." : "أدخلي الرمز المرسل إلى بريدك لإكمال التسجيل."}
      footer={<>عندك حساب؟ <Link className="font-extrabold text-brand" href={`/login?redirect=${encodeURIComponent(redirect)}`}>دخول</Link></>}>
      {step === "form" ? (
        <form className="space-y-3.5" onSubmit={async (e) => {
          e.preventDefault(); setErr(""); setFe({});
          if (form.password !== form.password_confirmation) return setFe({ password: ["تأكيد كلمة المرور غير مطابق."] });
          setBusy(true);
          try { const r = await api.post("/auth/register", form); setDev(r.otp?.dev_code || ""); setStep("verify"); } catch (x) { if (x instanceof ApiError) { setFe(x.errors); setErr(Object.keys(x.errors).length ? "" : x.message); } else setErr("تعذّر إنشاء الحساب."); } finally { setBusy(false); }
        }}>
          <Field label="الاسم الكامل" error={fe.name?.[0]}><input className="input" required autoComplete="name" value={form.name} onChange={(e) => set("name", e.target.value)} /></Field>
          <Field label="البريد الإلكتروني" error={fe.email?.[0]}><input className="input ltr text-start" type="email" required autoComplete="email" value={form.email} onChange={(e) => set("email", e.target.value)} /></Field>
          <Field label="الهاتف (اختياري)"><input className="input ltr text-start" type="tel" autoComplete="tel" value={form.phone} onChange={(e) => set("phone", e.target.value)} placeholder="09xxxxxxxx" /></Field>
          <div><span className="label">وين بدك تبدي؟</span>
            <div className="grid grid-cols-3 gap-2">{[["store", "وصلة", "موضة وتسوق"], ["express", "طلباتي", "مطاعم وتوصيل"], ["both", "الاثنين", "أتنقل بينهم"]].map(([k, t, d]) => (
              <button type="button" key={k} onClick={() => set("preferred_channel", k)} aria-pressed={form.preferred_channel === k} className={cx("rounded-2xl border-2 p-2.5 text-center transition", form.preferred_channel === k ? "border-brand bg-brand-soft" : "border-line hover:border-brand/50")}><b className="block text-sm">{t}</b><small className="text-[10px] text-muted">{d}</small></button>))}</div></div>
          <Field label="كلمة المرور (8 أحرف على الأقل)" error={fe.password?.[0]}><PasswordInput value={form.password} onChange={(v) => set("password", v)} autoComplete="new-password" invalid={!!fe.password} /></Field>
          <Field label="تأكيد كلمة المرور"><PasswordInput value={form.password_confirmation} onChange={(v) => set("password_confirmation", v)} autoComplete="new-password" /></Field>
          <button className="btn btn-primary btn-lg btn-block" disabled={busy}>{busy ? "جاري الإنشاء…" : "إنشاء حساب"}</button>
          <Err text={err} />
        </form>
      ) : <VerifyBox email={form.email} devCode={dev} setDev={setDev} onDone={finish} />}
    </AuthShell>
  );
}

export function ForgotForm() {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<any>(null);
  const [err, setErr] = useState("");
  return (
    <AuthShell title="نسيتِ كلمة المرور؟" subtitle="أدخلي بريدك وسنرسل لكِ تعليمات إعادة التعيين." footer={<Link className="font-extrabold text-brand" href="/login">العودة لتسجيل الدخول</Link>}>
      <form className="space-y-3.5" onSubmit={async (e) => { e.preventDefault(); setBusy(true); setErr(""); try { setRes(await api.post("/auth/forgot-password", { email })); } catch (x) { setErr(x instanceof ApiError ? x.flat : "تعذّر الإرسال."); } finally { setBusy(false); } }}>
        <Field label="البريد الإلكتروني"><input className="input ltr text-start" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
        <button className="btn btn-primary btn-lg btn-block" disabled={busy}>{busy ? "جاري الإرسال…" : "إرسال التعليمات"}</button>
      </form>
      {res && (
        <div className="mt-4 space-y-2 rounded-2xl bg-emerald-50 p-4 text-sm font-bold text-emerald-900">
          <p>{res.message}</p>
          {res.dev_code && <p className="text-xs">وضع التجربة — الرمز: <span className="ltr tracking-widest">{res.dev_code}</span> · <Link className="underline" href={`/reset-password?email=${encodeURIComponent(email)}`}>متابعة لتعيين كلمة المرور</Link></p>}
        </div>
      )}
      <Err text={err} />
    </AuthShell>
  );
}

export function ResetForm() {
  const sp = useSearchParams();
  const finish = useFinish();
  const [f, setF] = useState({ email: sp.get("email") || "", token: sp.get("token") || "", code: "", password: "", password_confirmation: "" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  return (
    <AuthShell title="تعيين كلمة مرور جديدة" subtitle="أدخلي الرمز من الرسالة أو استخدمي رابط البريد." footer={<Link className="font-extrabold text-brand" href="/login">تسجيل الدخول</Link>}>
      <form className="space-y-3.5" onSubmit={async (e) => {
        e.preventDefault(); setBusy(true); setErr("");
        try {
          const r = await api.post("/auth/reset-password", { email: f.email, token: f.token || undefined, code: f.token ? undefined : f.code, password: f.password, password_confirmation: f.password_confirmation });
          if (r.token) finish(r); else setMsg(r.message || "تم الحفظ.");
        } catch (x) { setErr(x instanceof ApiError ? x.flat : "تعذّر الحفظ."); } finally { setBusy(false); }
      }}>
        <Field label="البريد الإلكتروني"><input className="input ltr text-start" type="email" required value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
        {!f.token && <Field label="رمز التحقق (OTP)"><input className="input text-center text-lg font-extrabold tracking-[0.4em]" inputMode="numeric" maxLength={6} value={f.code} onChange={(e) => setF({ ...f, code: e.target.value.replace(/\D/g, "") })} /></Field>}
        <Field label="كلمة المرور الجديدة"><PasswordInput value={f.password} onChange={(v) => setF({ ...f, password: v })} autoComplete="new-password" /></Field>
        <Field label="تأكيد كلمة المرور"><PasswordInput value={f.password_confirmation} onChange={(v) => setF({ ...f, password_confirmation: v })} autoComplete="new-password" /></Field>
        <button className="btn btn-primary btn-lg btn-block" disabled={busy}>{busy ? "جاري الحفظ…" : "حفظ كلمة المرور"}</button>
      </form>
      {msg && <p className="mt-3 rounded-xl bg-emerald-50 px-3.5 py-2.5 text-sm font-bold text-emerald-800">{msg}</p>}<Err text={err} />
    </AuthShell>
  );
}
