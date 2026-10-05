"use client";

import { useEffect, useMemo, useState } from "react";
import { Ruler } from "lucide-react";
import { cx } from "@/lib/format";

type Row = Record<string, any>;
const DEFAULT_COLS = [
  { key: "chest", label: "الصدر Chest" }, { key: "waist", label: "الخصر Waist" },
  { key: "hip", label: "الورك Hip" }, { key: "length", label: "الطول Length" },
];
const DEFAULT_ROWS: Row[] = [
  { size: "XS", chest: 82, waist: 64, hip: 88, length: 60 }, { size: "S", chest: 86, waist: 68, hip: 92, length: 62 },
  { size: "M", chest: 90, waist: 72, hip: 96, length: 64 }, { size: "L", chest: 96, waist: 78, hip: 102, length: 66 },
  { size: "XL", chest: 102, waist: 84, hip: 108, length: 68 }, { size: "XXL", chest: 108, waist: 90, hip: 114, length: 70 },
];

/** Size chart (admin-defined `columns/rows`, or a sensible default for apparel) + "Find my size". */
export function SizeGuide({ chart, onSuggest }: { chart?: any; onSuggest?: (size: string) => void }) {
  const [unit, setUnit] = useState<"cm" | "in">(chart?.unit === "in" ? "in" : "cm");
  const [suggested, setSuggested] = useState("");
  const [inputs, setInputs] = useState<Record<string, string>>({});
  useEffect(() => { if (chart?.unit) setUnit(chart.unit === "in" ? "in" : "cm"); }, [chart?.unit]);

  const adminTable = chart?.columns?.length && chart?.rows?.length;
  const measureCols = chart?.measurements?.length ? chart.measurements : adminTable ? chart.columns.slice(1).map((c: string, i: number) => ({ key: `c${i}`, label: c })) : DEFAULT_COLS;
  const baseRows: Row[] = useMemo(() => {
    if (adminTable) return chart.rows.map((r: string[]) => { const o: Row = { size: r[0] }; measureCols.forEach((c: any, i: number) => { o[c.key] = Number(r[i + 1]) || r[i + 1]; }); return o; });
    return DEFAULT_ROWS;
  }, [chart, adminTable]); // eslint-disable-line react-hooks/exhaustive-deps
  const fromIn = chart?.unit === "in";
  const rows = baseRows.map((r) => {
    const o: Row = { size: r.size };
    measureCols.forEach((c: any) => {
      const cm = Number(r[c.key]) * (fromIn ? 2.54 : 1);
      o[c.key] = unit === "cm" ? cm : cm / 2.54;
    });
    return o;
  });
  const cell = (v: any) => (v == null || Number.isNaN(Number(v)) ? "—" : unit === "cm" ? Math.round(Number(v)) : Number(v).toFixed(1));

  function suggest() {
    const filled = measureCols.map((c: any) => ({ k: c.key, v: Number(inputs[c.key]) })).filter((x: any) => x.v > 0);
    if (!filled.length) return setSuggested("");
    let best = "", score = Infinity;
    for (const r of rows) {
      const s = filled.reduce((a: number, f: any) => a + Math.abs(Number(r[f.k]) - f.v), 0);
      if (s < score) { score = s; best = r.size; }
    }
    setSuggested(best);
    if (best) onSuggest?.(best);
  }

  return (
    <section id="size-guide" className="card card-pad scroll-mt-28">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-lg font-extrabold"><Ruler size={20} className="text-brand" /> دليل المقاسات</h2>
        <div className="inline-flex rounded-full bg-brand-soft p-1 text-xs font-extrabold">
          {(["cm", "in"] as const).map((u) => <button key={u} onClick={() => setUnit(u)} className={cx("rounded-full px-3 py-1 uppercase transition", unit === u ? "bg-brand text-white" : "text-brand-strong")}>{u}</button>)}
        </div>
      </div>
      <div className="overflow-x-auto rounded-xl border border-line">
        <table className="tbl text-center">
          <thead><tr><th className="text-center">المقاس</th>{measureCols.map((c: any) => <th key={c.key} className="text-center">{c.label}</th>)}</tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.size} className={cx(suggested === r.size && "!bg-brand-soft")}>
                <td className="font-extrabold">{r.size}</td>{measureCols.map((c: any) => <td key={c.key}>{cell(r[c.key])}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-xs text-muted">{chart?.note || "القياسات تقريبية وقد تختلف حسب القصة (Fit)."}</p>
      <div className="mt-4 rounded-2xl bg-brand-tint p-4">
        <h3 className="text-sm font-extrabold">Find My Size — اقترحي مقاسي</h3>
        <p className="mb-3 mt-0.5 text-xs text-muted">أدخلي قياساتك بالـ{unit === "cm" ? "سنتيمتر" : "إنش"} وسنقترح المقاس الأقرب.</p>
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          {measureCols.map((c: any) => (
            <label key={c.key}><span className="label">{c.label}</span>
              <input className="input" type="number" min={1} step={0.5} value={inputs[c.key] || ""} onChange={(e) => setInputs({ ...inputs, [c.key]: e.target.value })} /></label>
          ))}
        </div>
        <div className="mt-3 flex items-center gap-3"><button className="btn btn-primary btn-sm" onClick={suggest}>اقترحي المقاس</button>
          {suggested && <p className="text-sm font-bold">المقاس المقترح: <span className="rounded-lg bg-brand px-2.5 py-0.5 text-white">{suggested}</span></p>}</div>
      </div>
    </section>
  );
}
