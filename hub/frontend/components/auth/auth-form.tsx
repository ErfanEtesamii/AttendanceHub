"use client";

import { FormEvent, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { AuthField } from "./auth-field";

type Mode = "login" | "register" | "forgot";
type Errors = Partial<Record<"name" | "username" | "email" | "password", string>>;

const TITLE: Record<Mode, string> = { login: "ورود به AttendHub", register: "ساخت حساب", forgot: "بازیابی رمز عبور" };
const LEAD: Record<Mode, string> = {
  login: "با ایمیل یا نام کاربری خود وارد شوید.",
  register: "چند ثانیه وقت می‌برد؛ بعد از ساخت حساب، کد تأیید ایمیل را وارد می‌کنید.",
  forgot: "ایمیل حساب را بنویسید تا کد بازیابی برایتان ارسال شود.",
};
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const USERNAME_RE = /^[a-z0-9_]{3,32}$/;

export function AuthForm({ mode }: { mode: Mode }) {
  const [message, setMessage] = useState("");
  const [errors, setErrors] = useState<Errors>({});
  const [pending, setPending] = useState(false);
  const router = useRouter();
  const searchParams = useSearchParams();

  const validate = (d: FormData): Errors => {
    const e: Errors = {};
    const email = String(d.get("email") ?? "").trim();
    if (mode === "register") {
      if (String(d.get("name") ?? "").trim().length < 2) e.name = "نام را وارد کنید (حداقل ۲ حرف).";
      if (!USERNAME_RE.test(String(d.get("username") ?? ""))) e.username = "فقط حروف کوچک انگلیسی، عدد و _ (۳ تا ۳۲ کاراکتر)، مثل ali_rezaei";
    }
    if (mode === "login" ? !email : !EMAIL_RE.test(email)) e.email = mode === "login" ? "ایمیل یا نام کاربری را وارد کنید." : "ایمیل معتبر وارد کنید، مثل name@company.com";
    if (mode !== "forgot") {
      const pw = String(d.get("password") ?? "");
      if (mode === "login" ? !pw : pw.length < 8) e.password = mode === "login" ? "رمز عبور را وارد کنید." : "رمز عبور حداقل ۸ کاراکتر باشد.";
    }
    return e;
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const found = validate(data);
    setErrors(found); setMessage("");
    if (Object.keys(found).length) { (event.currentTarget.querySelector("[aria-invalid=true]") as HTMLElement | null)?.focus(); return; }
    setPending(true);
    const url = mode === "forgot" ? "/api/v1/auth/otp/request" : `/api/v1/auth/${mode}`;
    const body = mode === "forgot" ? { email: data.get("email"), purpose: "reset_password" } : mode === "login" ? { identifier: data.get("email"), password: data.get("password") } : { email: data.get("email"), username: data.get("username"), password: data.get("password"), name: data.get("name") };
    try {
      const response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "same-origin", body: JSON.stringify(body) });
      if (!response.ok) {
        const text = response.status === 429 ? "تعداد تلاش‌ها زیاد بود؛ چند دقیقه بعد دوباره امتحان کنید." : response.status === 409 ? "این ایمیل یا نام کاربری قبلاً ثبت شده است." : mode === "login" ? "ایمیل/نام کاربری یا رمز عبور درست نیست." : "انجام درخواست ممکن نشد. دوباره تلاش کنید.";
        throw new Error(text);
      }
      const result = mode === "login" ? await response.json() : null;
      if (result?.status === "two_factor_required") { router.replace(`/verify?two_factor=1&email=${encodeURIComponent(result.email)}`); return; }
      if (mode === "forgot") router.replace(`/verify?reset=1&email=${encodeURIComponent(String(data.get("email")))}`);
      else if (mode === "register") router.replace(`/verify?email=${encodeURIComponent(String(data.get("email")))}`);
      else {
        const callbackUrl = searchParams.get("callbackUrl");
        const target = callbackUrl && callbackUrl.startsWith("/") && !callbackUrl.startsWith("//") && !callbackUrl.startsWith("/\\") ? callbackUrl : result?.is_platform_admin ? "/platform" : "/dashboard"; // مالک سیستم مستقیم به پنل خودش می‌رود
        router.replace(target);
        router.refresh();
      }
    } catch (err) { setMessage(err instanceof Error && err.message ? err.message : "اتصال برقرار نشد. دوباره تلاش کنید."); } finally { setPending(false); }
  };

  return (
    <form onSubmit={submit} className="form" noValidate>
      <h1>{TITLE[mode]}</h1>
      <p className="muted">{LEAD[mode]}</p>
      {mode === "register" && <>
        <AuthField label="نام و نام خانوادگی" name="name" autoComplete="name" error={errors.name} />
        <AuthField label="نام کاربری" name="username" dir="ltr" autoComplete="username" error={errors.username} hint="حروف کوچک انگلیسی، عدد و _"
          onInput={(e) => { e.currentTarget.value = e.currentTarget.value.toLowerCase(); }} />
      </>}
      <AuthField label={mode === "login" ? "ایمیل یا نام کاربری" : "ایمیل"} name="email" dir="ltr" type={mode === "login" ? "text" : "email"} autoComplete="email" error={errors.email} />
      {mode !== "forgot" && <AuthField label="رمز عبور" name="password" type="password" reveal dir="ltr" autoComplete={mode === "register" ? "new-password" : "current-password"} error={errors.password} hint={mode === "register" ? "حداقل ۸ کاراکتر" : undefined} />}
      <button className="btn primary" type="submit" disabled={pending} aria-busy={pending} style={{ width: "100%", minHeight: 48 }}>{pending ? "در حال ارسال…" : mode === "forgot" ? "ارسال کد" : mode === "login" ? "ورود" : "ساخت حساب"}</button>
      <p className={`form-msg err`} role="alert" aria-live="assertive">{message}</p>
    </form>
  );
}
