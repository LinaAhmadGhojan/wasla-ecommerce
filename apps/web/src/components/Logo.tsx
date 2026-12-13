import { cx } from "@/lib/format";

/**
 * علامة وصلة المعتمدة: الحقيبة + الصح الصفراء + دبوس التوصيل.
 * tone="light" على الخلفيات الغامقة، "brand" على الفاتحة. ring = الدائرة الشفافة حول الحقيبة.
 */
export function WaslaMark({ className, tone = "brand", ring = false }: { className?: string; tone?: "brand" | "light"; ring?: boolean }) {
  const body = tone === "light" ? "#ffffff" : "var(--brand)";
  return (
    <svg viewBox={ring ? "170 100 660 660" : "240 150 520 560"} role="img" aria-label="وصلة" className={cx("wasla-mark shrink-0", className)}>
      {ring && (
        <circle cx="500" cy="430" r="318" fill={tone === "light" ? "rgba(255,255,255,.14)" : "rgba(13,134,147,.08)"}
          stroke={tone === "light" ? "rgba(255,255,255,.35)" : "rgba(13,134,147,.28)"} strokeWidth="6" />
      )}
      <g className="wasla-bag">
        <path d="M385 300 C385 150 615 150 615 300" fill="none" stroke={body} strokeWidth="40" strokeLinecap="round" />
        <path d="M315 285 H685 a36 36 0 0 1 36 33 L748 520 C752 560 735 590 700 600 H590 L500 700 L410 600 H300 C265 590 248 560 252 520 L279 318 a36 36 0 0 1 36 -33 Z" fill={body} />
        <path className="wasla-check" d="M408 445 L474 511 L598 377" fill="none" stroke="#FFC933" strokeWidth="50" strokeLinecap="round" strokeLinejoin="round" />
      </g>
    </svg>
  );
}

/** الشعار الكامل: الحقيبة + «وصلة» والابتسامة الصفراء تحتها. */
export function WaslaLogo({
  className, tone = "brand", ring = false, markClass = "h-9 w-9", textClass = "text-2xl",
}: { className?: string; tone?: "brand" | "light"; ring?: boolean; markClass?: string; textClass?: string }) {
  return (
    <span className={cx("wasla-logo inline-flex items-center gap-2 leading-none", className)} dir="rtl">
      <WaslaMark tone={tone} ring={ring} className={markClass} />
      <span className="inline-flex flex-col items-center">
        <span className={cx("font-extrabold tracking-tight", tone === "light" ? "text-white" : "text-brand", textClass)}>وصلة</span>
        <svg viewBox="0 0 120 18" className="-mt-1 h-2 w-full" aria-hidden="true">
          <path className="wasla-smile" d="M5 5 Q58 19 113 5" fill="none" stroke="#FFC933" strokeWidth="6" strokeLinecap="round" />
        </svg>
      </span>
    </span>
  );
}
