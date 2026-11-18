"use client";

import { useEffect, useState } from "react";
import { OtpInput } from "@/components/otp-input";
import { Card } from "@/components/ui/kit";

const MSG: Record<number, string> = { 422: "شماره‌ی موبایل معتبر نیست؛ مثل 09123456789", 429: "درخواست‌ها زیاد است؛ کمی بعد دوباره تلاش کنید.", 502: "ارسال پیامک ناموفق بود؛ دوباره تلاش کنید.", 503: "سرویس پیامک پیکربندی نشده است؛ با پشتیبانی تماس بگیرید." };

// تأیید موبایل با پیامک (الزامی برای ساخت شرکت). onVerified وقتی صدا زده می‌شود که سرور تأیید کرده باشد.
export function PhoneVerify({ onVerified }: { onVerified: () => void }) {
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [sent, setSent] = useState(false);
  const [wait, setWait] = useState(0);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  useEffect(() => { if (wait <= 0) return; const t = setTimeout(() => setWait(wait - 1), 1000); return () => clearTimeout(t); }, [wait]);

  const post = (path: string, body: unknown) => fetch(`/api/v1/auth/phone/${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
  async function send() {
    setBusy(true); setMsg("");
    const r = await post("request", { phone });
    setBusy(false);
    if (!r) return setMsg("اتصال برقرار نشد.");
    if (!r.ok) return setMsg(MSG[r.status] ?? "ارسال کد ممکن نشد.");
    setSent(true); setCode(""); setWait(60);
  }
  async function verify() {
    setBusy(true); setMsg("");
    const r = await post("verify", { phone, code });
    setBusy(false);
    if (r?.ok) return onVerified();
    setMsg("کد اشتباه یا منقضی است. پس از ۵ تلاش ناموفق باید کد جدید بگیرید."); setCode("");
  }
  return (
    <Card title="تأیید شماره‌ی موبایل">
      <p className="muted">ساخت شرکت به ایمیل تأییدشده و موبایل تأییدشده نیاز دارد. ایمیل شما تأیید شده است؛ کد پیامکی را وارد کنید.</p>
      <label className="field"><span>شماره‌ی موبایل</span><input dir="ltr" inputMode="tel" value={phone} disabled={sent && wait > 0} onChange={(e) => setPhone(e.target.value)} placeholder="09123456789" autoComplete="tel" /></label>
      {!sent ? <button type="button" className="btn primary" disabled={busy || phone.trim().length < 10} onClick={send}>ارسال کد پیامکی</button> : (
        <div className="form">
          <OtpInput value={code} onChange={setCode} disabled={busy} />
          <button type="button" className="btn primary" disabled={busy || code.length !== 6} onClick={verify}>تأیید</button>
          <button type="button" className="btn ghost" disabled={busy || wait > 0} onClick={send}>{wait > 0 ? `ارسال دوباره تا ${wait.toLocaleString("fa-IR")} ثانیه‌ی دیگر` : "ارسال دوباره‌ی کد"}</button>
        </div>
      )}
      <p className="form-msg err" role="alert" aria-live="assertive">{msg}</p>
    </Card>
  );
}
