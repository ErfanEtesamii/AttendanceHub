"use client";

import { FormEvent, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Badge, Card, PageHeader } from "@/components/ui/kit";
import { ConfirmDialog } from "@/components/ui/modal";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/api";

export default function SettingsPage() {
  const router = useRouter();
  const toast = useToast();
  const [locale, setLocale] = useState("fa");
  const [theme, setTheme] = useState("system");
  const [twoFactor, setTwoFactor] = useState(false);
  const [err, setErr] = useState("");
  const [confirmAll, setConfirmAll] = useState(false);

  useEffect(() => {
    api<{ locale: string; theme: string }>("/auth/preferences").then((d) => { setLocale(d.locale); setTheme(d.theme); }).catch(() => {});
    api<{ enabled: boolean }>("/auth/two-factor").then((d) => setTwoFactor(d.enabled)).catch(() => {});
  }, []);

  async function save(e: FormEvent) {
    e.preventDefault();
    try { await api("/auth/preferences", { method: "PATCH", json: { locale, theme } }); toast("تنظیمات ذخیره شد."); } catch (x) { toast((x as Error).message, true); }
  }
  async function toggle2fa(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); setErr("");
    const password = new FormData(e.currentTarget).get("password");
    try { await api("/auth/two-factor", { method: "PATCH", json: { enabled: !twoFactor, current_password: password } }); router.replace("/login"); }
    catch { setErr("رمز فعلی نادرست است یا تغییر ناموفق بود."); }
  }
  async function logoutAll() {
    try { await api("/auth/logout-all", { method: "POST" }); router.replace("/login"); } catch { toast("خروج از نشست‌ها ناموفق بود.", true); setConfirmAll(false); }
  }

  return (
    <>
      <PageHeader title="تنظیمات حساب" sub="ظاهر، امنیت و نشست‌ها" />
      <Card title="ظاهر">
        <form className="form" onSubmit={save}>
          <div className="form-grid">
            <label className="field"><span>زبان</span><select value={locale} onChange={(e) => setLocale(e.target.value)}><option value="fa">فارسی</option><option value="en">English</option></select></label>
            <label className="field"><span>تم</span><select value={theme} onChange={(e) => setTheme(e.target.value)}><option value="system">خودکار</option><option value="light">روشن</option><option value="dark">تیره</option></select></label>
          </div>
          <div className="modal-actions"><button className="btn primary" type="submit">ذخیره</button></div>
        </form>
      </Card>
      <Card title="ورود دومرحله‌ای">
        <form className="form" onSubmit={toggle2fa}>
          <p>وضعیت: <Badge tone={twoFactor ? "green" : "orange"} dot>{twoFactor ? "فعال" : "غیرفعال"}</Badge></p>
          <p className="muted u-copy">پس از تغییر، برای ورود دوباره از شما خواسته می‌شود وارد شوید.</p>
          <label className="field"><span>رمز فعلی</span><input required name="password" type="password" autoComplete="current-password" dir="ltr" /></label>
          <div className={`form-msg${err ? " err" : ""}`} role="alert">{err}</div>
          <div className="modal-actions"><button className="btn ghost" type="submit">{twoFactor ? "غیرفعال‌سازی" : "فعال‌سازی"}</button></div>
        </form>
      </Card>
      <Card title="نشست‌ها" className="card--danger">
        <p className="muted u-copy">از همه‌ی دستگاه‌ها، از جمله این دستگاه، خارج می‌شوید.</p>
        <button type="button" className="btn danger" onClick={() => setConfirmAll(true)}>خروج از همه‌ی دستگاه‌ها</button>
      </Card>
      {confirmAll && <ConfirmDialog title="خروج از همه‌ی دستگاه‌ها" message="همه‌ی نشست‌های فعال شما بسته می‌شود." confirmText="خروج" danger onConfirm={logoutAll} onClose={() => setConfirmAll(false)} />}
    </>
  );
}
