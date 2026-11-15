"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Icon } from "@/components/ui/icon";
import { Badge, Card, EmptyState, ErrorState, PageHeader, Skeleton, Stat } from "@/components/ui/kit";
import { useToast } from "@/components/ui/toast";

type Company = { name: string; slug: string; role: string; status?: string };

const ROLE_FA: Record<string, string> = { owner: "مالک", admin: "مدیر", manager: "سرپرست", hr: "منابع انسانی", employee: "کارمند" };
const canEnter = (role: string) => role !== "employee";

export default function DashboardPage() {
  const toast = useToast();
  const [companies, setCompanies] = useState<Company[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(() => {
    setFailed(false); setCompanies(null);
    fetch("/api/v1/companies").then((r) => { if (!r.ok) throw new Error(); return r.json(); }).then(setCompanies).catch(() => setFailed(true));
  }, []);
  useEffect(load, [load]);

  // SSO: توکن یک‌بارمصرف (≤۶۰ ثانیه) در fragment آدرس؛ هر شکست با علت مشخص
  async function enterPanel(slug: string) {
    setBusy(slug);
    try {
      const response = await fetch(`/api/v1/companies/${encodeURIComponent(slug)}/panel-link`, { method: "POST", credentials: "same-origin" });
      if (response.ok) { const { url } = await response.json(); window.location.assign(url); return; }
      toast(response.status === 503 ? "موتور حضور و غیاب به این Hub وصل نیست. با install.ps1 -WithEngine اجرا کنید." : response.status === 404 ? "به پنل این شرکت دسترسی ندارید." : "ورود به پنل ممکن نشد. چند لحظه بعد دوباره تلاش کنید.", true);
    } catch { toast("اتصال برقرار نشد.", true); }
    setBusy(null);
  }

  if (failed) return <><PageHeader title="داشبورد" /><ErrorState message="دریافت شرکت‌ها ناموفق بود." onRetry={load} /></>;
  if (companies === null) return <><PageHeader title="داشبورد" /><Skeleton kind="cards" /></>;
  const owned = companies.filter((c) => c.role === "owner").length;
  return (
    <>
      <PageHeader title="داشبورد" sub="شرکت‌های شما و دسترسی سریع به پنل‌ها" actions={<Link className="btn primary" href="/dashboard/companies/new"><Icon name="plus" size={16} /> ثبت شرکت جدید</Link>} />
      {companies.length === 0 ? (
        <EmptyState icon="leave" message="هنوز شرکتی ندارید" hint="برای راه‌اندازی حضور و غیاب، نخستین شرکت خود را ثبت کنید؛ کمتر از ده دقیقه طول می‌کشد." action={<Link className="btn primary" href="/dashboard/companies/new">ثبت شرکت</Link>} />
      ) : (
        <>
          <div className="stat-grid">
            <Stat icon="leave" tone="purple" value={companies.length.toLocaleString("fa-IR")} label="شرکت‌های شما" />
            <Stat icon="user" tone="green" value={owned.toLocaleString("fa-IR")} label="مالکیت" />
          </div>
          <div className="grid-2">
            {companies.map((c) => (
              <Card key={c.slug} title={c.name}>
                <div className="stack">
                  <div><Badge tone="purple">{ROLE_FA[c.role] ?? c.role}</Badge> <Badge tone="green" dot>فعال</Badge></div>
                  <div className="muted ltr">{c.slug}</div>
                  <div className="header-actions">
                    {canEnter(c.role) ? (
                      <>
                        <button type="button" className="btn primary" disabled={busy === c.slug} aria-busy={busy === c.slug} onClick={() => enterPanel(c.slug)}><Icon name="attendance" size={16} /> پنل حضور و غیاب</button>
                        <Link className="btn ghost" href={`/c/${c.slug}/admin`}><Icon name="settings" size={16} /> مدیریت شرکت</Link>
                      </>
                    ) : <span className="muted">دسترسی کارمند از طریق بات تلگرام است.</span>}
                  </div>
                </div>
              </Card>
            ))}
          </div>
        </>
      )}
    </>
  );
}
