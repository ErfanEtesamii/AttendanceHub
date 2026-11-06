"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

type Overview = { name: string; status: string; member_count: number; attendance_mode: string; bot_configured: boolean; first_member_invited: boolean; policy_tested: boolean; engine_status: string };

export default function CompanyAdminPage({ params }: { params: Promise<{ slug: string }> }) {
  const [slug, setSlug] = useState("");
  const [overview, setOverview] = useState<Overview | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    params.then(({ slug: value }) => {
      setSlug(value);
      return fetch(`/api/v1/companies/${encodeURIComponent(value)}/overview`);
    }).then((response) => { if (!response.ok) throw new Error("overview"); return response.json(); }).then(setOverview).catch(() => setError(true));
  }, [params]);
  const base = `/c/${encodeURIComponent(slug)}/admin`;
  const links = [["company", "اطلاعات شرکت"], ["members", "اعضا"], ["invitations", "دعوت‌نامه‌ها"], ["attendance-policy", "سیاست حضور"], ["bot", "اتصال بات"], ["audit", "رویدادها"], ["settings", "تنظیمات"], ["attendance", "حضور و غیاب"]];
  return <main className="mx-auto max-w-4xl p-8">
    <h1 className="text-2xl font-bold">پنل مدیریت شرکت</h1>
    {error ? <p role="alert" className="mt-4">دریافت وضعیت شرکت ناموفق بود.</p> : !overview ? <p className="mt-4" aria-busy="true">در حال دریافت وضعیت شرکت…</p> : <>
      <section className="mt-5 grid gap-3 sm:grid-cols-3">
        <div className="rounded border p-4"><b>{overview.name}</b><p>وضعیت: {overview.status}</p></div>
        <div className="rounded border p-4">اعضای فعال: {overview.member_count}<p>روش حضور: {overview.attendance_mode}</p></div>
        <div className="rounded border p-4">موتور حضور: {overview.engine_status === "not_connected" ? "هنوز متصل نشده" : overview.engine_status}</div>
      </section>
      <section className="mt-6 rounded border p-5"><h2 className="font-semibold">چک‌لیست راه‌اندازی</h2><ul className="mt-3 space-y-2">
        <li>{overview.bot_configured ? "✓" : "○"} بات آماده است</li>
        <li>{overview.first_member_invited ? "✓" : "○"} اولین عضو دعوت شده است</li>
        <li>{overview.policy_tested ? "✓" : "○"} سیاست حضور تست شده است</li>
      </ul></section>
      {overview.engine_status === "not_connected" && <p className="mt-4 rounded border p-4">نمایش رخدادهای حضور پس از اتصال موتور حضور فعال می‌شود.</p>}
    </>}
    <nav className="mt-6 flex flex-wrap gap-4" aria-label="بخش‌های پنل شرکت">{links.map(([path, label]) => <Link key={path} href={`${base}/${path}`} className="text-blue-700 underline">{label}</Link>)}</nav>
  </main>;
}
