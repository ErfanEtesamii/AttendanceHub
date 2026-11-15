"use client";
import { useId, useState } from "react";

// فیلد فرم موتور: .field + خطای هم‌خط (.form-msg.err) — بدون پیام پیش‌فرض مرورگر
type Props = Omit<React.InputHTMLAttributes<HTMLInputElement>, "id"> & { label: string; error?: string; hint?: string; reveal?: boolean };
export function AuthField({ label, error, hint, reveal, type, ...rest }: Props) {
  const id = useId();
  const [shown, setShown] = useState(false);
  const isPass = type === "password" && reveal;
  return (
    <div className="field">
      <label htmlFor={id}><span>{label}</span></label>
      <div style={{ position: "relative" }}>
        <input id={id} type={isPass && shown ? "text" : type} aria-invalid={error ? true : undefined} aria-describedby={`${id}-m`} {...rest} />
        {isPass && <button type="button" className="icon-btn" aria-label={shown ? "پنهان‌کردن رمز" : "نمایش رمز"} onClick={() => setShown(!shown)} style={{ position: "absolute", insetInlineStart: 4, top: 2 }}>
          <svg viewBox="0 0 24 24"><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></svg>
        </button>}
      </div>
      <div id={`${id}-m`} className={`form-msg${error ? " err" : ""}`} role={error ? "alert" : undefined}>{error ?? hint ?? ""}</div>
    </div>
  );
}
