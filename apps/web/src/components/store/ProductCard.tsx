"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { GitCompareArrows, Heart, ShoppingBag, Zap } from "lucide-react";
import { Img, Stars } from "@/components/ui";
import { useAuth, useConfig, useToast } from "@/components/providers";
import { cx, discountPct, effectivePrice, hasDiscount, productUrl } from "@/lib/format";
import { isInCompare, toggleCompare } from "@/lib/local";
import { useWishlist } from "@/lib/wishlist";

export function ProductCard({ product, compare = false, match, priority }: { product: any; compare?: boolean; match?: string | null; priority?: boolean }) {
  const cfg = useConfig();
  const { user } = useAuth();
  const router = useRouter();
  const toast = useToast();
  const wl = useWishlist();
  const [cmp, setCmp] = useState(false);
  useEffect(() => {
    setCmp(isInCompare(product.id));
    const h = () => setCmp(isInCompare(product.id));
    window.addEventListener("wasla:compare-changed", h);
    return () => window.removeEventListener("wasla:compare-changed", h);
  }, [product.id]);

  const kind = product.pricing_kind || "product";
  const now = product.sale_price_syp && hasDiscount(product) ? product.sale_price_syp : (product.price_syp ?? cfg.syp(effectivePrice(product), kind));
  const old = hasDiscount(product) ? (product.price_syp ?? cfg.syp(product.price, kind)) : null;
  const wished = wl.has(product.id);
  const href = productUrl(product.id);
  const cutout = String(product.image || "").includes("/products/dj/"); // transparent studio cut-outs look better contained on white

  async function onHeart(e: React.MouseEvent) {
    e.preventDefault();
    if (!user) return router.push(`/login?redirect=${encodeURIComponent(window.location.pathname + window.location.search)}`);
    try { const on = await wl.toggle(product.id); toast(on ? "أُضيف للمفضلة" : "أُزيل من المفضلة", "info"); } catch { toast("تعذّر تحديث المفضلة", "err"); }
  }

  return (
    <article className="group relative flex flex-col">
      <Link href={href} className={cx("relative block aspect-[3/4] overflow-hidden rounded-[1.1rem]", cutout ? "bg-white ring-1 ring-line" : "bg-brand-tint")} aria-label={product.name}>
        <Img src={product.image} alt={product.name} className={cx("size-full transition duration-700 group-hover:scale-[1.06]", cutout ? "object-contain p-3" : "object-cover")} fallback="🛍️" {...(priority ? { loading: "eager" as const } : {})} />
        <span className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/25 via-transparent to-transparent opacity-0 transition group-hover:opacity-100" />
        <div className="absolute start-2.5 top-2.5 flex flex-col gap-1">
          {old && <span className="badge bg-gold text-brand-deep shadow">-{discountPct(product)}%</span>}
          {product.is_flash_sale && <span className="badge bg-brand-deep text-gold shadow"><Zap size={11} className="fill-current" /> عرض سريع</span>}
          {product.fast_delivery && !product.is_flash_sale && <span className="badge bg-white/95 text-brand-deep shadow">توصيل سريع</span>}
        </div>
        {match && <span className="badge absolute end-2.5 top-12 bg-brand text-white shadow">{match}</span>}
        <button onClick={onHeart} aria-label={wished ? "إزالة من المفضلة" : "إضافة للمفضلة"} aria-pressed={wished}
          className="absolute end-2.5 top-2.5 grid size-9 place-items-center rounded-full bg-white/95 text-brand-deep shadow-md transition hover:scale-110">
          <Heart size={17} className={cx(wished && "fill-rose-500 stroke-rose-500")} />
        </button>
        <span className="absolute inset-x-2.5 bottom-2.5 hidden translate-y-3 items-center justify-center gap-1.5 rounded-full bg-gold py-2.5 text-[13px] font-extrabold text-brand-deep opacity-0 shadow-lg transition duration-300 group-hover:translate-y-0 group-hover:opacity-100 lg:flex">
          <ShoppingBag size={15} /> اختاري المقاس
        </span>
        {compare && (
          <button onClick={(e) => { e.preventDefault(); toggleCompare(product.id); }} title="مقارنة" aria-label="مقارنة" aria-pressed={cmp}
            className={cx("absolute bottom-2.5 start-2.5 grid size-8 place-items-center rounded-full shadow-md transition lg:hidden", cmp ? "bg-brand text-white" : "bg-white/95 text-brand")}><GitCompareArrows size={15} /></button>
        )}
      </Link>
      <div className="flex flex-1 flex-col gap-1 px-0.5 pt-3">
        {product.brand?.name && <p className="text-[11px] font-extrabold tracking-wide text-brand">{product.brand.name}</p>}
        <Link href={href}><h3 className="line-clamp-2 text-[13px] font-semibold leading-snug text-ink/90 transition group-hover:text-brand-deep">{product.name}</h3></Link>
        {product.total_reviews > 0 && (
          <div className="flex items-center gap-1.5 text-[11px] text-muted"><Stars value={product.rating} size={12} /><span>({product.total_reviews})</span></div>
        )}
        <div className="mt-auto flex flex-wrap items-baseline gap-x-2 pt-0.5">
          <span className="text-[15.5px] font-extrabold text-brand-deep sm:text-base">{Math.round(now).toLocaleString("en-US")} <small className="text-[11px] font-bold text-muted">ل.س</small></span>
          {old && <span className="price-old text-xs font-bold text-muted">{Math.round(old).toLocaleString("en-US")}</span>}
          {compare && (
            <button onClick={() => toggleCompare(product.id)} title="مقارنة" aria-pressed={cmp}
              className={cx("ms-auto hidden size-8 place-items-center rounded-full lg:grid", cmp ? "bg-brand text-white" : "text-muted hover:bg-brand-tint hover:text-brand")}><GitCompareArrows size={15} /></button>
          )}
        </div>
      </div>
    </article>
  );
}

export function ProductGridSkeleton({ n = 8 }: { n?: number }) {
  return (
    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-3 xl:grid-cols-4">
      {Array.from({ length: n }).map((_, i) => (
        <div key={i}>
          <div className="skeleton aspect-[3/4] !rounded-[1.1rem]" />
          <div className="space-y-2 pt-3"><div className="skeleton h-4 w-5/6" /><div className="skeleton h-5 w-1/3" /></div>
        </div>
      ))}
    </div>
  );
}
