"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Icon } from "@/components/ui/icon";
import { Badge, Card, ErrorState, PageHeader, Skeleton } from "@/components/ui/kit";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/api";
import { useSlug } from "@/lib/use-slug";

type Overview = { engine_status: string };

export default function AttendancePage({ params }: { params: Promise<{ slug: string }> }) {
  const slug = useSlug(params);
  const toast = useToast();
  const [status, setStatus] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState<"panel" | "sync" | null>(null);
  const load = useCallback(() => { setFailed(false); api<Overview>(`/companies/${encodeURIComponent(slug)}/overview`).then((o) => setStatus(o.engine_status)).catch(() => setFailed(true)); }, [slug]);
  useEffect(load, [load]);

  async function openPanel() {
    setBusy("panel");
    try { const { url } = await api<{ url: string }>(`/companies/${encodeURIComponent(slug)}/panel-link`, { method: "POST" }); window.location.assign(url); return; }
    catch (e) { toast(e instanceof ApiError && e.status === 503 ? "موتور حضور و غیاب به Hub وصل نیست (install.ps1 -WithEngine)." : (e as Error).message, true); }
    setBusy(null);
  }
  async function sync() {
    setBusy("sync");
    try { await api(`/companies/${encodeURIComponent(slug)}/engine/resync`, { method: "POST" }); toast("شرکت با موتور حضور همگام شد."); load(); }
    catch (e) { toast((e as Error).message, true); }
    setBusy(null);
  }

  if (failed) return <><PageHeader title="حضور و غیاب" /><ErrorState message="دریافت وضعیت موتور ناموفق بود." onRetry={load} /></>;
  if (status === null) return <><PageHeader title="حضور و غیاب" /><Skeleton kind="list" rows={2} /></>;
  const ok = status === "active";
  return (
    <>
      <PageHeader title="حضور و غیاب" sub="رکوردهای تردد، مرخصی، گزارش‌ها و برنامه‌ی هفته در پنل موتور حضور و غیاب مدیریت می‌شوند." />
      <Card primary title="پنل حضور و غیاب">
        <div className="stack">
          <div><Badge tone={ok ? "green" : status === "suspended" ? "red" : "orange"} dot>{ok ? "موتور متصل است" : status === "suspended" ? "شرکت در موتور معلق است" : "موتور هنوز این شرکت را نمی‌شناسد"}</Badge></div>
          <p className="muted u-copy">{ok ? "با یک کلیک و بدون ورود دوباره وارد پنل می‌شوید." : "برای ساخت شرکت در موتور و همگام‌سازی اعضا، «اتصال به موتور» را بزنید؛ سپس پنل را باز کنید."}</p>
          <div className="header-actions">
            <button type="button" className="btn primary" disabled={busy !== null} aria-busy={busy === "panel"} onClick={openPanel}><Icon name="attendance" size={16} /> باز کردن پنل حضور و غیاب</button>
            {!ok && <button type="button" className="btn ghost" disabled={busy !== null} aria-busy={busy === "sync"} onClick={sync}><Icon name="live" size={16} /> اتصال به موتور</button>}
            <Link className="btn ghost" href={`/c/${encodeURIComponent(slug)}/admin`}>بازگشت به نمای کلی</Link>
          </div>
        </div>
      </Card>
    </>
  );
}
