"use client";
// تب‌های موتور: .tabs > .tab(.active)؛ role=tablist و حرکت با کلیدهای جهت‌دار
export function Tabs<T extends string>({ items, value, onChange, label }: { items: [T, string][]; value: T; onChange: (v: T) => void; label: string }) {
  const move = (i: number, d: number) => { const n = items[(i + d + items.length) % items.length][0]; onChange(n); document.getElementById(`tab-${n}`)?.focus(); };
  return (
    <div className="tabs" role="tablist" aria-label={label}>
      {items.map(([v, l], i) => (
        <button key={v} id={`tab-${v}`} type="button" role="tab" aria-selected={value === v} tabIndex={value === v ? 0 : -1} className={`tab${value === v ? " active" : ""}`}
          onClick={() => onChange(v)} onKeyDown={(e) => { if (e.key === "ArrowLeft") move(i, 1); else if (e.key === "ArrowRight") move(i, -1); }}>{l}</button>
      ))}
    </div>
  );
}
