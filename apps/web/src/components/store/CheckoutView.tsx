"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { Check, Gift, MapPin, Pencil, Plus, Ticket, Wallet } from "lucide-react";
import { api, ApiError, toForm } from "@/lib/api";
import { cx, formatSyp } from "@/lib/format";
import { clearGuestWhere, getGuestCart } from "@/lib/local";
import { useAuth, useConfig, useToast } from "@/components/providers";
import { EmptyState, Field, PageLoader } from "@/components/ui";
import { AddressData, AddressForm } from "./AddressForm";
import { useCartLines } from "./CartView";

type Step = "choose" | "map" | "payment";

export function CheckoutView() {
  const router = useRouter();
  const cfg = useConfig();
  const toast = useToast();
  const { user, ready, refresh } = useAuth();
  const { lines, loading: cartLoading } = useCartLines();
  const [addresses, setAddresses] = useState<any[]>([]);
  const [loadingAddr, setLoadingAddr] = useState(true);
  const [step, setStep] = useState<Step>("choose");
  const [selected, setSelected] = useState<number | null>(null);
  const [mapMode, setMapMode] = useState<"new" | "edit">("edit");
  const [formInit, setFormInit] = useState<any>(null);
  const [formKey, setFormKey] = useState(0);
  const [saving, setSaving] = useState(false);
  const [addrErr, setAddrErr] = useState("");

  const [shipKey, setShipKey] = useState("standard");
  const [coupon, setCoupon] = useState("");
  const [applied, setApplied] = useState<{ code: string; aed: number } | null>(null);
  const [cMsg, setCMsg] = useState<{ t: string; err: boolean } | null>(null);
  const [wallet, setWallet] = useState(0);
  const [points, setPoints] = useState(0);
  const [notes, setNotes] = useState("");
  const [gift, setGift] = useState({ on: false, wrap: false, message: "", name: "", phone: "", address: "" });
  const [method, setMethod] = useState("");
  const [code, setCode] = useState("");
  const [receipt, setReceipt] = useState<File | null>(null);
  const [proofErr, setProofErr] = useState<{ t: string; f: "code" | "receipt" } | null>(null);
  const [placing, setPlacing] = useState(false);
  const [orderErr, setOrderErr] = useState("");
  const codeRef = useRef<HTMLInputElement>(null);
  const receiptRef = useRef<HTMLInputElement>(null);

  const storeLines = lines.filter((l) => l.kind !== "express");
  const local = storeLines.filter((l) => l.kind === "local");
  const external = storeLines.filter((l) => l.kind === "external");
  const methods = cfg.payments.methods;
  const rules = cfg.payments.rules[method] || {};
  const allowsCode = [...(rules.require || []), ...(rules.require_one_of || [])].includes("transfer_code");
  const allowsReceipt = [...(rules.require || []), ...(rules.require_one_of || [])].includes("receipt");
  const needsProof = ["al_haram", "fouad", "sham_cash"].includes(method);

  useEffect(() => { if (!method && Object.keys(methods).length) setMethod(Object.keys(methods)[0]); }, [methods, method]);
  useEffect(() => { try { setCoupon(sessionStorage.getItem("wasla_coupon") || ""); } catch { /* ignore */ } }, []);

  useEffect(() => {
    if (!ready || !user) { if (ready) setLoadingAddr(false); return; }
    api.get("/addresses").then((a) => {
      setAddresses(a);
      const def = a.find((x: any) => x.is_default) || a[0];
      if (def) { setSelected(def.id); setStep("choose"); } else startNew(a);
    }).catch(() => {}).finally(() => setLoadingAddr(false));
  }, [ready, user?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const selectedAddr = addresses.find((a) => a.id === selected) || null;
  const subtotal = storeLines.reduce((s, l) => s + l.unitSyp * l.quantity, 0);
  const aedSubtotal = storeLines.reduce((s, l) => s + (l.kind === "local" ? Number(l.raw.unit_price_now ?? 0) : Number(l.raw.unit_price || 0)) * l.quantity, 0);
  const shipMethods = cfg.shipping.methods;
  const shipFee = cfg.syp(Number(shipMethods[shipKey]?.fee || 0), "product");
  const giftFee = gift.on && gift.wrap ? cfg.syp(cfg.shipping.gift_wrapping_fee, "product") : 0;
  const discount = applied ? cfg.syp(applied.aed, "product") : 0;
  const credit = Math.min(Number(wallet || 0) + Number(points || 0), user?.store_credit_syp || 0);
  const total = Math.max(0, subtotal + shipFee + giftFee - discount - credit);
  const amountText = formatSyp(total);

  function startNew(list = addresses) {
    setMapMode("new"); setFormInit({ is_default: list.length === 0, country: "سوريا", label_type: "home", label: "البيت", recipient_name: user?.name || "", phone: user?.phone || "" });
    setFormKey((k) => k + 1); setStep("map");
  }
  function startEdit() { if (!selectedAddr) return; setMapMode("edit"); setFormInit({ ...selectedAddr }); setFormKey((k) => k + 1); setStep("map"); }

  async function saveAddress(a: AddressData) {
    setSaving(true); setAddrErr("");
    try {
      const { id, ...body } = a as any;
      for (const k of ["label_type_ar", "has_coordinates", "created_at", "updated_at", "user_id"]) delete (body as any)[k];
      const saved = id ? await api.put(`/addresses/${id}`, body) : await api.post("/addresses", body);
      setAddresses((list) => { const rest = list.filter((x) => x.id !== saved.id).map((x) => (saved.is_default ? { ...x, is_default: false } : x)); return [saved, ...rest]; });
      setSelected(saved.id); setStep("payment");
    } catch (e) { setAddrErr(e instanceof ApiError ? e.flat : "تعذّر حفظ العنوان."); } finally { setSaving(false); }
  }

  async function applyCoupon() {
    if (!coupon.trim()) return;
    setCMsg({ t: "جاري التحقق…", err: false });
    try {
      const d = await api.get("/v1/coupons/preview", { code: coupon.trim(), subtotal: aedSubtotal || 1 });
      setApplied({ code: d.code, aed: Number(d.discount || 0) }); setCoupon(d.code);
      try { sessionStorage.setItem("wasla_coupon", d.code); } catch { /* ignore */ }
      setCMsg({ t: d.name ? `تم تطبيق: ${d.name}` : "تم تطبيق الكوبون.", err: false });
    } catch (e) { setApplied(null); setCMsg({ t: e instanceof ApiError ? e.flat : "الكوبون غير صالح.", err: true }); }
  }
  useEffect(() => { if (coupon && !applied && aedSubtotal > 0 && step === "payment") applyCoupon(); }, [step, aedSubtotal]); // eslint-disable-line react-hooks/exhaustive-deps

  function proofFail(t: string, f: "code" | "receipt") {
    setProofErr({ t, f }); setOrderErr(t);
    setTimeout(() => (f === "receipt" ? receiptRef.current : codeRef.current)?.scrollIntoView({ behavior: "smooth", block: "center" }), 30);
  }

  async function place() {
    if (!selected || !selectedAddr) return;
    if (!selectedAddr.has_coordinates) { setOrderErr("حدّدي موقع التوصيل على الخريطة أولاً."); setStep("map"); return; }
    if (needsProof) {
      if (method === "sham_cash" && !code.trim()) return proofFail("كود شام كاش إلزامي — أدخليه من تطبيق شام كاش.", "code");
      if (["al_haram", "fouad"].includes(method) && !code.trim() && !receipt) return proofFail("ارفعي صورة الوصل أو أدخلي كود التحويل.", allowsCode ? "code" : "receipt");
    }
    if (method === "store_credit" && (user?.store_credit_syp || 0) < total + credit) return setOrderErr("رصيد المتجر غير كافٍ لهذا الطلب.");
    setPlacing(true); setOrderErr(""); setProofErr(null);
    try {
      const extItems = external.map((l) => { const it = l.raw; return {
        platform_id: it.platform?.id || undefined, product_name: it.product_name, external_url: it.external_url, external_product_id: it.external_product_id || null,
        quantity: it.quantity, unit_price: it.unit_price || 0, image: it.image || null,
        variant_data: { quote: it.quote || null, sku: it.sku || null, color: it.color || null, color_name: it.color_name || null, size: it.size || null, size_name: it.size_name || null, goods_id: it.goods_id || null, image: it.image || null },
      }; });
      const fd = toForm({
        shipping_address_id: selected, payment_method: method, shipping_method: shipKey, coupon_code: applied?.code, customer_notes: notes.trim(),
        wallet_amount: wallet > 0 ? wallet : undefined, points_used: points > 0 ? points : undefined, is_gift: gift.on,
        ...(gift.on ? { gift_wrapping: gift.wrap, gift_message: gift.message, gift_recipient_name: gift.name, gift_recipient_phone: gift.phone, gift_recipient_address: gift.address } : {}),
        transfer_code: code.trim(), receipt, external_items: extItems.length ? JSON.stringify(extItems) : undefined,
      });
      if (extItems.length) fd.set("external_items", JSON.stringify(extItems));
      const data = await api.post("/orders", fd);
      clearGuestWhere((i) => i.type === "external" || i.type === "local");
      try { sessionStorage.removeItem("wasla_coupon"); } catch { /* ignore */ }
      window.dispatchEvent(new CustomEvent("wasla-cart-changed"));
      await refresh();
      router.push(`/order-confirmation?orders=${(data.orders || [data.order]).map((o: any) => o.id).join(",")}`);
    } catch (e) { setOrderErr(e instanceof ApiError ? (e.data?.message || e.flat) : "تعذّر تأكيد الطلب. حاولي مرة ثانية."); } finally { setPlacing(false); }
  }

  if (!ready || cartLoading || loadingAddr) return <PageLoader text="جاري تحميل الدفع…" />;
  if (!user) return <div className="wrap py-10"><EmptyState icon="🔐" title="سجّلي دخولك لإتمام الطلب" text="لتأكيد الطلب وتتبعه لازم يكون عندك حساب." action={<Link href="/login?redirect=/checkout" className="btn btn-primary btn-lg">دخول / تسجيل</Link>} /></div>;
  if (!storeLines.length) return <div className="wrap py-10"><EmptyState icon="🛒" title="لا توجد منتجات للدفع" text={lines.length ? "سلتك تحتوي أطباقاً من «طلباتي» فقط — أكملي طلب الطعام من السلة." : "سلتك فارغة."} action={<Link href={lines.length ? "/cart" : "/shop"} className="btn btn-primary">{lines.length ? "العودة للسلة" : "تصفّحي المنتجات"}</Link>} /></div>;

  const steps: [Step, string][] = [["choose", "العنوان"], ["map", "الخريطة"], ["payment", "الدفع"]];
  const idx = steps.findIndex(([k]) => k === step);

  return (
    <div className="wrap py-5 sm:py-8">
      <h1 className="h-title mb-4">إتمام الطلب</h1>
      <ol className="mb-5 flex items-center gap-2 text-sm font-extrabold" aria-label="خطوات الدفع">
        {steps.map(([k, l], i) => (
          <li key={k} className="flex flex-1 items-center gap-2">
            <button onClick={() => { if (i < idx || (k === "payment" && selectedAddr?.has_coordinates)) setStep(k); }} className={cx("flex items-center gap-2 rounded-full px-3 py-1.5 transition", i === idx ? "bg-brand text-white" : i < idx ? "bg-brand-soft text-brand-strong" : "bg-white text-muted ring-1 ring-line")}>
              <span className="grid size-5 place-items-center rounded-full bg-black/10 text-[11px]">{i < idx ? <Check size={12} /> : i + 1}</span>{l}
            </button>
            {i < steps.length - 1 && <span className="h-0.5 flex-1 rounded bg-line" />}
          </li>
        ))}
      </ol>

      <div className="grid items-start gap-5 lg:grid-cols-[1fr_22rem]">
        <div className="space-y-5">
          {step === "choose" && (
            <section className="card card-pad space-y-4">
              <div><h2 className="text-lg font-extrabold">اختاري عنوان التوصيل</h2><p className="text-sm text-muted">احفظي عدة عناوين (بيت / عمل / آخر) واختاري واحداً لهذا الطلب.</p></div>
              {addresses.length ? <div className="grid gap-2.5 sm:grid-cols-2">
                {addresses.map((a) => (
                  <label key={a.id} className={cx("flex cursor-pointer gap-3 rounded-2xl border-2 p-3.5 transition", selected === a.id ? "border-brand bg-brand-tint" : "border-line hover:border-brand/50")}>
                    <input type="radio" name="addr" className="mt-1 accent-[var(--brand)]" checked={selected === a.id} onChange={() => setSelected(a.id)} />
                    <div className="min-w-0 text-sm"><p className="flex items-center gap-1.5 font-extrabold"><MapPin size={15} className="text-brand" />{a.label || a.label_type_ar}{a.is_default && <span className="badge badge-brand">افتراضي</span>}</p>
                      <p className="mt-1 text-muted">{a.recipient_name} · <span className="ltr">{a.phone}</span></p><p className="text-muted">{a.street_address}، {a.city}</p>
                      {!a.has_coordinates && <p className="mt-1 text-xs font-bold text-warn">⚠ الموقع غير محدد على الخريطة</p>}</div>
                  </label>))}
              </div> : <p className="rounded-xl bg-brand-tint p-4 text-sm text-muted">ما في عناوين محفوظة بعد.</p>}
              <div className="flex flex-wrap gap-2"><button className="btn btn-soft" onClick={() => startNew()}><Plus size={16} /> عنوان جديد</button>{selectedAddr && <button className="btn btn-outline" onClick={startEdit}><Pencil size={15} /> تعديل المختار</button>}</div>
              <button className="btn btn-primary btn-lg" disabled={!selected} onClick={() => (selectedAddr?.has_coordinates ? setStep("payment") : startEdit())}>التالي: {selectedAddr?.has_coordinates ? "الدفع" : "تحديد الموقع على الخريطة"}</button>
            </section>
          )}

          {step === "map" && (
            <section className="card card-pad">
              <h2 className="mb-1 text-lg font-extrabold">{mapMode === "new" ? "عنوان جديد على الخريطة" : "أكّدي الموقع على الخريطة"}</h2>
              <p className="mb-4 text-sm text-muted">حرّكي الدبوس أو استخدمي GPS، وأضيفي ملاحظات للمندوب إن لزم.</p>
              <AddressForm key={formKey} initial={formInit} saving={saving} error={addrErr} submitLabel={mapMode === "new" ? "حفظ ومتابعة للدفع" : "تحديث ومتابعة للدفع"} onSubmit={saveAddress} onCancel={() => setStep("choose")} showCancel={addresses.length > 0} />
            </section>
          )}

          {step === "payment" && selectedAddr && (<>
            <div className="card flex flex-wrap items-center gap-2 px-4 py-3 text-sm"><MapPin size={16} className="text-brand" /><b>التوصيل إلى:</b><span className="text-muted">{selectedAddr.label} — {selectedAddr.street_address}، {selectedAddr.city}</span><button className="ms-auto text-xs font-extrabold text-brand" onClick={() => setStep("choose")}>تغيير</button></div>

            <section className="card card-pad"><h2 className="mb-3 text-lg font-extrabold">طريقة الشحن</h2>
              <div className="grid gap-2.5 sm:grid-cols-2">{Object.entries(shipMethods).map(([k, m]) => (
                <label key={k} className={cx("flex cursor-pointer items-center gap-3 rounded-2xl border-2 p-3.5", shipKey === k ? "border-brand bg-brand-tint" : "border-line")}>
                  <input type="radio" name="ship" className="accent-[var(--brand)]" checked={shipKey === k} onChange={() => setShipKey(k)} />
                  <div><p className="font-extrabold">{m.label}</p><p className="text-xs text-muted">{m.eta} · {m.fee > 0 ? formatSyp(cfg.syp(m.fee, "product")) : "مجاني"}</p></div></label>))}</div></section>

            <section className="card card-pad space-y-3"><h2 className="flex items-center gap-2 text-lg font-extrabold"><Ticket size={19} className="text-brand" /> كوبون / محفظة / نقاط</h2>
              <div className="flex gap-2"><input className="input ltr flex-1 text-start uppercase" placeholder="كود الخصم" disabled={!!applied} value={coupon} onChange={(e) => setCoupon(e.target.value)} />
                {!applied ? <button className="btn btn-soft" onClick={applyCoupon}>تطبيق</button> : <button className="btn btn-ghost" onClick={() => { setApplied(null); setCoupon(""); setCMsg(null); try { sessionStorage.removeItem("wasla_coupon"); } catch { /* ignore */ } }}>إزالة</button>}</div>
              {cMsg && <p className={cx("text-xs font-bold", cMsg.err ? "text-danger" : "text-success")}>{cMsg.t}</p>}
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label={`رصيد المحفظة (متاح ${formatSyp(user.store_credit_syp)})`}><div className="relative"><Wallet size={15} className="absolute start-3 top-1/2 -translate-y-1/2 text-muted" /><input className="input !ps-9" type="number" min={0} max={user.store_credit_syp} value={wallet || ""} onChange={(e) => setWallet(Math.max(0, Number(e.target.value)))} placeholder="0" /></div></Field>
                <Field label="استخدام نقاط (1 نقطة = 1 ل.س)"><input className="input" type="number" min={0} value={points || ""} onChange={(e) => setPoints(Math.max(0, Number(e.target.value)))} placeholder="0" /></Field>
              </div></section>

            <section className="card card-pad space-y-3"><h2 className="text-lg font-extrabold">ملاحظات الطلب</h2>
              <textarea className="textarea !min-h-16" rows={2} placeholder="ملاحظات للتوصيل أو الطلب…" value={notes} onChange={(e) => setNotes(e.target.value)} />
              <label className="flex cursor-pointer items-center gap-2.5 text-sm font-extrabold"><input type="checkbox" className="size-4 accent-[var(--brand)]" checked={gift.on} onChange={(e) => setGift({ ...gift, on: e.target.checked })} /><Gift size={17} className="text-brand" /> هذا الطلب هدية</label>
              {gift.on && (
                <div className="space-y-3 rounded-2xl bg-brand-tint p-4">
                  <label className="flex cursor-pointer items-center gap-2.5 text-sm font-bold"><input type="checkbox" className="size-4 accent-[var(--brand)]" checked={gift.wrap} onChange={(e) => setGift({ ...gift, wrap: e.target.checked })} /> تغليف هدية (+{formatSyp(cfg.syp(cfg.shipping.gift_wrapping_fee, "product"))})</label>
                  <div className="grid gap-3 sm:grid-cols-2"><Field label="اسم المستلم"><input className="input" value={gift.name} onChange={(e) => setGift({ ...gift, name: e.target.value })} /></Field><Field label="هاتف المستلم"><input className="input ltr text-start" value={gift.phone} onChange={(e) => setGift({ ...gift, phone: e.target.value })} /></Field></div>
                  <Field label="عنوان المستلم"><textarea className="textarea !min-h-14" rows={2} value={gift.address} onChange={(e) => setGift({ ...gift, address: e.target.value })} /></Field>
                  <Field label="رسالة الهدية"><textarea className="textarea !min-h-14" rows={2} placeholder="كل عام وأنتِ بخير…" value={gift.message} onChange={(e) => setGift({ ...gift, message: e.target.value })} /></Field>
                </div>)}</section>

            <section className="card card-pad space-y-3"><h2 className="text-lg font-extrabold">طريقة الدفع</h2>
              <div className="grid gap-2.5">{Object.entries(methods).map(([k, label]) => (
                <label key={k} className={cx("flex cursor-pointer items-start gap-3 rounded-2xl border-2 p-3.5 transition", method === k ? "border-brand bg-brand-tint" : "border-line hover:border-brand/50")}>
                  <input type="radio" name="pay" className="mt-1 accent-[var(--brand)]" checked={method === k} onChange={() => { setMethod(k); setProofErr(null); setCode(""); setReceipt(null); }} />
                  {cfg.payments.icons[k] && /* eslint-disable-next-line @next/next/no-img-element */ <img src={cfg.payments.icons[k]} alt="" className="size-10 shrink-0 rounded-lg object-contain" />}
                  <div className="min-w-0 text-sm"><p className="font-extrabold">{label}{k === "store_credit" && <span className="ms-2 text-xs font-bold text-muted">(رصيدك: {formatSyp(user.store_credit_syp)})</span>}</p>
                    {cfg.payments.accounts[k] && <p className="mt-0.5 text-xs font-bold text-brand-strong">{cfg.payments.accounts[k]}</p>}
                    <p className="mt-0.5 text-xs text-muted">{(cfg.payments.instructions[k] || "").replace("{amount}", amountText)}</p></div></label>))}</div>
              {needsProof && (
                <div className={cx("space-y-3 rounded-2xl border p-4", proofErr ? "border-danger bg-red-50/60" : "border-line bg-brand-tint")}>
                  <h3 className="text-sm font-extrabold">إثبات الدفع</h3>
                  {allowsCode && <Field label={method === "sham_cash" ? "كود شام كاش (إلزامي)" : "كود التحويل / كود العملية"} error={proofErr?.f === "code" ? proofErr.t : undefined}>
                    <input ref={codeRef} className={cx("input ltr text-start", proofErr?.f === "code" && "is-invalid")} autoComplete="off" value={code} onChange={(e) => { setCode(e.target.value); setProofErr(null); }} placeholder={method === "sham_cash" ? "أدخلي كود شام كاش" : "كود التحويل (اختياري إذا رفعتِ الوصل)"} /></Field>}
                  {allowsReceipt && <Field label="صورة الوصل" error={proofErr?.f === "receipt" ? proofErr.t : undefined}><input ref={receiptRef} type="file" accept="image/*" className={cx("input", proofErr?.f === "receipt" && "is-invalid")} onChange={(e) => { setReceipt(e.target.files?.[0] || null); setProofErr(null); }} /></Field>}
                </div>)}
            </section>
          </>)}
        </div>

        <aside className="card card-pad space-y-3 lg:sticky lg:top-24">
          <h2 className="text-lg font-extrabold">ملخص الطلب</h2>
          <ul className="max-h-60 space-y-2 overflow-y-auto text-sm">{storeLines.map((l) => (
            <li key={l.key} className="flex justify-between gap-2"><span className="line-clamp-1">{l.kind === "external" && <em className="me-1 rounded bg-sky-100 px-1.5 text-[10px] font-extrabold not-italic text-sky-800">{l.raw.platform?.name || "خارجي"}</em>}{l.name} × {l.quantity}</span><b className="shrink-0">{formatSyp(l.unitSyp * l.quantity)}</b></li>))}</ul>
          <div className="divider !my-2" />
          <Row k="المجموع الفرعي" v={formatSyp(subtotal)} />
          <Row k="الشحن" v={shipFee > 0 ? formatSyp(shipFee) : "مجاني"} />
          {giftFee > 0 && <Row k="تغليف هدية" v={formatSyp(giftFee)} />}
          {discount > 0 && <Row k={`خصم (${applied?.code})`} v={`−${formatSyp(discount)}`} good />}
          {credit > 0 && <Row k="محفظة / نقاط" v={`−${formatSyp(credit)}`} good />}
          <div className="flex items-baseline justify-between border-t border-line pt-3"><span className="font-extrabold">الإجمالي</span><span className="text-2xl font-extrabold text-brand-strong">{amountText}</span></div>
          {step === "payment" ? <button className="btn btn-primary btn-lg btn-block" disabled={placing || !selectedAddr?.has_coordinates} onClick={place}>{placing ? "جاري تأكيد الطلب…" : "تأكيد الطلب"}</button>
            : step === "choose" ? <button className="btn btn-primary btn-lg btn-block" disabled={!selected} onClick={() => (selectedAddr?.has_coordinates ? setStep("payment") : startEdit())}>متابعة</button>
              : <p className="rounded-xl bg-brand-tint px-3 py-2 text-center text-xs font-bold text-muted">احفظي العنوان من النموذج للمتابعة للدفع.</p>}
          {orderErr && <p role="alert" className="rounded-xl bg-red-50 px-3.5 py-2.5 text-sm font-bold text-danger">{orderErr}</p>}
          {external.length > 0 && <p className="text-[11px] text-muted">منتجات المتاجر الخارجية تُشترى بعد تأكيد الدفع، وتصل ضمن نفس الطلبية.</p>}
        </aside>
      </div>
    </div>
  );
}

function Row({ k, v, good }: { k: string; v: string; good?: boolean }) {
  return <div className={cx("flex justify-between text-sm", good && "font-bold text-success")}><span className={good ? "" : "text-muted"}>{k}</span><b>{v}</b></div>;
}
