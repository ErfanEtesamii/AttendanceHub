"use client";

import { FormEvent, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { AuthField } from "@/components/auth/auth-field";

export default function VerifyPage() {
  const [message, setMessage] = useState(""); const [pending, setPending] = useState(false); const params = useSearchParams(); const router = useRouter(); const email = params.get("email") ?? ""; const reset = params.get("reset") === "1"; const twoFactor = params.get("two_factor") === "1";
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setPending(true); setMessage(""); const data = new FormData(event.currentTarget);
    const response = await fetch("/api/v1/auth/otp/verify", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: data.get("email"), code: data.get("code"), ...(reset ? { new_password: data.get("password") } : {}), purpose: reset ? "reset_password" : twoFactor ? "login_2fa" : "verify_email" }) });
    if (response.ok && !reset) router.replace("/dashboard"); else setMessage(response.ok ? "رمز عبور شما تغییر کرد." : "کد نامعتبر یا منقضی است."); setPending(false);
  }
  const lead = reset ? "کد شش‌رقمی ایمیل‌شده و رمز جدید را وارد کنید." : twoFactor ? "کد تأیید دومرحله‌ای را وارد کنید." : "کد شش‌رقمی ارسال‌شده به ایمیل را وارد کنید.";
  return <><form onSubmit={submit} className="form"><h1>{reset ? "تأیید و تغییر رمز" : twoFactor ? "تأیید دومرحله‌ای" : "تأیید ایمیل"}</h1><p className="muted">{lead}</p>
    <AuthField label="ایمیل" name="email" type="email" dir="ltr" defaultValue={email} required />
    <AuthField label="کد شش‌رقمی" name="code" dir="ltr" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} autoComplete="one-time-code" required hint="کد در ایمیل شما؛ در حالت توسعه در لاگ بک‌اند چاپ می‌شود." />
    {reset && <AuthField label="رمز جدید" name="password" type="password" reveal dir="ltr" minLength={12} required hint="حداقل ۱۲ کاراکتر" />}
    <button className="btn primary" type="submit" disabled={pending} aria-busy={pending} style={{ width: "100%", minHeight: 48 }}>{pending ? "در حال بررسی…" : reset ? "تغییر رمز" : "تأیید و ورود"}</button>
    <p className={`form-msg ${message.includes("تغییر کرد") ? "ok" : "err"}`} role="alert">{message}</p></form>
    <p className="muted" style={{ textAlign: "center" }}><Link href="/login">بازگشت به ورود</Link></p></>;
}
