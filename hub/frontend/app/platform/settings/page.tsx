"use client";

import { type FormEvent, useCallback, useEffect, useState } from "react";
import { Card, ErrorState, PageHeader, Skeleton } from "@/components/ui/kit";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/api";

type Settings = { require_company_review: boolean; max_companies_per_user: number; shared_bot_username: string | null };

export default function PlatformSettings() {
  const toast = useToast();
  const [s, setS] = useState<Settings | null>(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(() => { setFailed(false); api<Settings>("/platform/settings").then(setS).catch(() => setFailed(true)); }, []);
  useEffect(load, [load]);
  async function save(e: FormEvent) {
    e.preventDefault();
    if (!s) return;
    try { await api("/platform/settings", { method: "PATCH", json: s }); toast("تنظیمات ذخیره شد."); } catch (err) { toast((err as Error).message, true); }
  }
  if (failed) return <><PageHeader title="تنظیمات پلتفرم" /><ErrorState message="دریافت تنظیمات ناموفق بود." onRetry={load} /></>;
  if (!s) return <><PageHeader title="تنظیمات پلتفرم" /><Skeleton kind="cards" /></>;
  return (
    <>
      <PageHeader title="تنظیمات پلتفرم" sub="قوانینی که برای همه‌ی شرکت‌ها اعمال می‌شود" />
      <Card>
        <form className="form" onSubmit={save}>
          <label className="field"><span><input type="checkbox" checked={s.require_company_review} onChange={(e) => setS({ ...s, require_company_review: e.target.checked })} /> شرکت‌های جدید پیش از فعال‌شدن بازبینی شوند</span></label>
          <div className="form-grid">
            <label className="field"><span>حداکثر شرکت برای هر کاربر</span><input type="number" min={1} max={100} value={s.max_companies_per_user} onChange={(e) => setS({ ...s, max_companies_per_user: Number(e.target.value) })} /></label>
            <label className="field"><span>نام‌کاربری بات مشترک</span><input dir="ltr" value={s.shared_bot_username ?? ""} onChange={(e) => setS({ ...s, shared_bot_username: e.target.value })} placeholder="my_attendance_bot" /></label>
          </div>
          <button className="btn primary" type="submit">ذخیره</button>
        </form>
      </Card>
    </>
  );
}
