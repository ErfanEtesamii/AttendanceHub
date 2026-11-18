"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useEffect, useState } from "react";
import { AuthField } from "@/components/auth/auth-field";
import { api } from "@/lib/api";

type Preview = { company_name: string; inviter_name: string | null; role: string; email: string; expires_at: string; has_account: boolean };
const ROLE_FA: Record<string, string> = { admin: "مدیر", manager: "سرپرست", hr: "منابع انسانی", employee: "کارمند" };
type View = { kind: "loading" } | { kind: "invalid" } | { kind: "ready"; token: string; info: Preview } | { kind: "done"; slug: string };

function Done({ slug }: { slug: string }) {
  const enc = encodeURIComponent(slug);
  return (
    <div className="form">
      <h1>به شرکت خوش آمدید 🎉</h1>
      <p className="muted">حساب شما آماده است. برای ثبت حضور:</p>
      <ol className="u-copy">
        <li>صفحه‌ی «حضور» را باز کنید و بات تلگرام یا بله شرکت را به حساب‌تان وصل کنید.</li>
        <li>از همان بات (یا صفحه‌ی وب) ورود و خروج را ثبت کنید.</li>
        <li>اگر مشکلی بود، از مدیر شرکت بخواهید روش حضور را بررسی کند.</li>
      </ol>
      <Link className="btn primary" href={`/c/${enc}/attendance`} style={{ width: "100%", minHeight: 48, textAlign: "center" }}>رفتن به صفحه‌ی حضور</Link>
    </div>
  );
}

export default function InvitePage() {
  const router = useRouter();
  const [view, setView] = useState<View>({ kind: "loading" });
  const [errors, setErrors] = useState<{ name?: string; password?: string }>({});
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState(false);

  useEffect(() => {
    const url = new URL(window.location.href);
    const done = url.searchParams.get("done");
    if (done) { setView({ kind: "done", slug: done }); return; }
    const token = url.searchParams.get("token");
    if (!token) { setView({ kind: "invalid" }); return; }
    window.history.replaceState(null, "", "/invite"); // توکن از نوار آدرس و تاریخچه پاک می‌شود
    api<Preview>(`/companies/invitations/preview?token=${encodeURIComponent(token)}`).then((info) => setView({ kind: "ready", token, info })).catch(() => setView({ kind: "invalid" }));
  }, []);

  if (view.kind === "loading") return <p className="muted" role="status" aria-live="polite">در حال بررسی دعوت‌نامه…</p>;
  if (view.kind === "done") return <Done slug={view.slug} />;
  if (view.kind === "invalid") return (
    <div className="form">
      <h1>این دعوت‌نامه معتبر نیست</h1>
      <p className="muted">لینک منقضی شده، قبلاً استفاده شده یا توسط مدیر لغو شده است. از مدیر شرکت بخواهید دعوت‌نامه‌ی تازه بفرستد.</p>
      <Link className="btn ghost" href="/login">ورود به حساب</Link>
    </div>
  );

  const { token, info } = view;
  const who = info.inviter_name ? `${info.inviter_name} شما را` : "شما را";
  const lead = <p className="muted">{who} با نقش «{ROLE_FA[info.role] ?? info.role}» به شرکت «{info.company_name}» دعوت کرده است.</p>;

  if (info.has_account) return (
    <div className="form">
      <h1>دعوت به {info.company_name}</h1>
      {lead}
      <p className="u-copy">با ایمیل <b dir="ltr">{info.email}</b> قبلاً حساب دارید. وارد شوید تا دعوت پذیرفته شود.</p>
      <Link className="btn primary" style={{ width: "100%", minHeight: 48, textAlign: "center" }} href={`/login?callbackUrl=${encodeURIComponent(`/dashboard/invitations?token=${token}`)}`}>ورود و پذیرش دعوت</Link>
    </div>
  );

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const name = String(f.get("name") ?? "").trim(), password = String(f.get("password") ?? "");
    const errs: typeof errors = {};
    if (name.length < 2) errs.name = "نام را وارد کنید (حداقل ۲ حرف).";
    if (password.length < 8) errs.password = "رمز عبور حداقل ۸ کاراکتر باشد.";
    setErrors(errs); setMessage("");
    if (Object.keys(errs).length) return;
    setPending(true);
    try {
      const r = await api<{ slug: string }>("/companies/invitations/accept-new", { method: "POST", json: { token, name, password } });
      setView({ kind: "done", slug: r.slug }); router.refresh();
    } catch (err) {
      const text = err instanceof Error ? err.message : "";
      setMessage(text.includes("معتبر نیست") ? "رمز عبور باید ترکیبی از حرف بزرگ و کوچک، عدد و نماد باشد (مثل Abcdef1!)." : text || "ساخت حساب ممکن نشد. دوباره تلاش کنید.");
    } finally { setPending(false); }
  }

  return (
    <form onSubmit={submit} className="form" noValidate>
      <h1>دعوت به {info.company_name}</h1>
      {lead}
      <AuthField label="ایمیل (از دعوت‌نامه)" value={info.email} readOnly dir="ltr" onChange={() => undefined} hint="این ایمیل قابل تغییر نیست." />
      <AuthField label="نام و نام خانوادگی" name="name" autoComplete="name" error={errors.name} />
      <AuthField label="رمز عبور" name="password" type="password" reveal dir="ltr" autoComplete="new-password" error={errors.password} hint="حداقل ۸ کاراکتر؛ ترکیب حرف بزرگ و کوچک، عدد و نماد" />
      <button className="btn primary" type="submit" disabled={pending} aria-busy={pending} style={{ width: "100%", minHeight: 48 }}>{pending ? "در حال ساخت حساب…" : "ساخت حساب و پیوستن"}</button>
      <p className="form-msg err" role="alert" aria-live="assertive">{message}</p>
    </form>
  );
}
