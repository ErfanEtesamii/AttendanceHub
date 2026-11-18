"use client";

import { useRef } from "react";

// ورودی کد ۶رقمی: همیشه LTR (ارقام)، پشتیبانی از paste و کد پیامکی خودکار، رقم‌های فارسی هم پذیرفته می‌شوند.
const toEn = (s: string) => s.replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d))).replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));
export function OtpInput({ value, onChange, disabled, label = "کد ۶ رقمی" }: { value: string; onChange: (v: string) => void; disabled?: boolean; label?: string }) {
  const refs = useRef<(HTMLInputElement | null)[]>([]);
  const digits = Array.from({ length: 6 }, (_, i) => value[i] ?? "");
  const set = (next: string, focus: number) => { onChange(next.slice(0, 6)); refs.current[Math.min(focus, 5)]?.focus(); };
  return (
    <div role="group" aria-label={label} dir="ltr" style={{ display: "flex", gap: 8, justifyContent: "center" }}>
      {digits.map((d, i) => (
        <input key={i} ref={(el) => { refs.current[i] = el; }} value={d} disabled={disabled} inputMode="numeric" autoComplete={i === 0 ? "one-time-code" : "off"} maxLength={6} aria-label={`${label} — رقم ${i + 1}`}
          style={{ width: 44, height: 52, textAlign: "center", fontSize: 22 }}
          onChange={(e) => {
            const v = toEn(e.target.value).replace(/\D/g, "");
            if (!v) return set(value.slice(0, i) + value.slice(i + 1), i);
            set((value.slice(0, i) + v + value.slice(i + 1)).slice(0, 6), i + v.length);
          }}
          onKeyDown={(e) => { if (e.key === "Backspace" && !d && i > 0) { e.preventDefault(); set(value.slice(0, i - 1) + value.slice(i), i - 1); } }}
          onPaste={(e) => { const v = toEn(e.clipboardData.getData("text")).replace(/\D/g, ""); if (v) { e.preventDefault(); set(v, v.length); } }} />
      ))}
    </div>
  );
}
