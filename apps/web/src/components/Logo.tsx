import { cx } from "@/lib/format";

/** Official Wasla mark (bag + check + delivery pin). `currentColor` so it works on teal, caramel, dark or white backgrounds. */
export function WaslaMark({ className }: { className?: string }) {
  return (
    <svg viewBox="230 140 540 580" role="img" aria-label="وصلة" className={cx("shrink-0", className)} fill="currentColor">
      <defs><mask id="wasla-check"><rect width="1000" height="1000" fill="#fff" /><path d="M408 445 L474 511 L598 377" fill="none" stroke="#000" strokeWidth="46" strokeLinecap="round" strokeLinejoin="round" /></mask></defs>
      <g mask="url(#wasla-check)">
        <path d="M385 300 C385 150 615 150 615 300" fill="none" stroke="currentColor" strokeWidth="36" strokeLinecap="round" />
        <path d="M315 285 H685 a36 36 0 0 1 36 33 L748 520 C752 560 735 590 700 600 H590 L500 700 L410 600 H300 C265 590 248 560 252 520 L279 318 a36 36 0 0 1 36 -33 Z" />
      </g>
    </svg>
  );
}

/** Horizontal lockup: mark + «وصلة». */
export function WaslaLogo({ className, markClass = "h-9", textClass = "text-2xl" }: { className?: string; markClass?: string; textClass?: string }) {
  return (
    <span className={cx("inline-flex items-center gap-2 leading-none", className)} dir="rtl">
      <WaslaMark className={cx("w-auto", markClass)} />
      <span className={cx("font-extrabold tracking-tight", textClass)}>وصلة</span>
    </span>
  );
}
