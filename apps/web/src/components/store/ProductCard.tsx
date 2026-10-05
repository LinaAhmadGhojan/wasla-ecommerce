"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { GitCompareArrows, Heart, Zap } from "lucide-react";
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
    <article className="group card relative flex flex-col overflow-hidden transition duration-200 hover:-translate-y-0.5 hover:shadow-pop">
      <Link href={href} className={cx("relative block aspect-[4/3] overflow-hidden sm:aspect-[4/5]", cutout ? "bg-white" : "bg-brand-tint")} aria-label={product.name}>
        <Img src={product.image} alt={product.name} className={cx("size-full transition duration-500 group-hover:scale-[1.05]", cutout ? "object-contain p-2 sm:p-3" : "object-cover")} fallback="🛍️" {...(priority ? { loading: "eager" as const } : {})} />
        <div className="absolute start-2 top-2 flex flex-col gap-1">
          {old && <span className="badge bg-rose-600 text-white shadow">-{discountPct(product)}%</span>}
          {product.is_flash_sale && <span className="badge bg-amber-400 text-amber-950 shadow"><Zap size={11} className="fill-current" /> Flash</span>}
          {product.fast_delivery && !product.is_flash_sale && <span className="badge bg-white/90 text-brand-strong shadow">توصيل سريع</span>}
        </div>
        {compare && (
          <button onClick={(e) => { e.preventDefault(); toggleCompare(product.id); }} title="مقارنة" aria-label="مقارنة" aria-pressed={cmp}
            className={cx("absolute bottom-2 start-2 grid size-8 place-items-center rounded-full shadow-md transition sm:hidden", cmp ? "bg-brand text-white" : "bg-white/95 text-brand")}><GitCompareArrows size={15} /></button>
        )}
        {match && <span className="badge absolute end-2 top-2 bg-brand text-white shadow">{match}</span>}
        <button onClick={onHeart} aria-label={wished ? "إزالة من المفضلة" : "إضافة للمفضلة"} aria-pressed={wished}
          className="absolute end-2 bottom-2 grid size-9 place-items-center rounded-full bg-white/95 text-brand shadow-md transition hover:scale-110">
          <Heart size={18} className={cx(wished && "fill-rose-500 stroke-rose-500")} />
        </button>
      </Link>
      <div className="flex flex-1 flex-col gap-1 p-2.5 sm:gap-1.5 sm:p-3">
        {product.brand?.name && <p className="text-[11px] font-extrabold text-brand">{product.brand.name}</p>}
        <h3 className="line-clamp-2 min-h-[2.3rem] text-[12.5px] font-bold leading-snug text-ink sm:min-h-[2.6rem] sm:text-[13px]">{product.name}</h3>
        {product.total_reviews > 0 && (
          <div className="flex items-center gap-1.5 text-[11px] text-muted"><Stars value={product.rating} size={12} /><span>({product.total_reviews})</span></div>
        )}
        <div className="mt-auto flex flex-wrap items-baseline gap-x-2">
          <span className={cx("text-[15px] font-extrabold sm:text-base", old ? "text-rose-600" : "text-brand-strong")}>{Math.round(now).toLocaleString("en-US")} <small className="text-[11px] font-bold">ل.س</small></span>
          {old && <span className="price-old text-xs font-bold text-muted">{Math.round(old).toLocaleString("en-US")}</span>}
        </div>
        <div className="mt-1 flex gap-1.5">
          <Link href={href} className="btn btn-primary btn-sm !min-h-9 flex-1">التفاصيل</Link>
          {compare && (
            <button onClick={() => toggleCompare(product.id)} title="مقارنة" aria-pressed={cmp}
              className={cx("btn btn-sm !px-2.5 max-sm:hidden", cmp ? "btn-soft ring-2 ring-brand" : "btn-outline")}><GitCompareArrows size={15} /></button>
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
        <div key={i} className="card overflow-hidden">
          <div className="skeleton aspect-[4/5] rounded-none" />
          <div className="space-y-2 p-3"><div className="skeleton h-3 w-1/3" /><div className="skeleton h-4 w-5/6" /><div className="skeleton h-5 w-1/2" /><div className="skeleton h-8" /></div>
        </div>
      ))}
    </div>
  );
}
