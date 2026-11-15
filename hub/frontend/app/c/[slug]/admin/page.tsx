"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Icon } from "@/components/ui/icon";
import { Badge, Card, ErrorState, PageHeader, Skeleton, Stat } from "@/components/ui/kit";
import { useToast } from "@/components/ui/toast";

type Usage = Record<string, { used: number; max: number }>;
type Overview = { name: string; status: string; member_count: number; attendance_mode: string; bot_configured: boolean; first_member_invited: boolean; policy_tested: boolean; engine_status: string; plan?: string; usage?: Usage };

const MODE_FA: Record<string, string> = { ip: "بر پایه IP", location: "بر پایه لوکیشن", ip_or_location: "IP یا لوکیشن", ip_and_location: "IP و لوکیشن", not_configured: "تنظیم نشده" };
const USAGE_LABEL: Record<string, string> = { members: "اعضا و دعوت‌های فعال", ip_ranges: "رنج‌های IP", geofences: "محدوده‌های جغرافیایی" };

export default function CompanyAdminPage({ params }: { params: Promise<{ slug: string }> }) {
  const toast = useToast();
  const [slug, setSlug] = useState("");
  const [data, setData] = useState<Overview | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState<"panel" | "sync" | null>(null);

  const load = useCallback(async (s: string) => {
    setFailed(false);
    try {
      const r = await fetch(`/api/v1/companies/${encodeURIComponent(s)}/overview`);
      if (!r.ok) throw new Error();
      setData(await r.json());
    } catch { setFailed(true); }
  }, []);
  useEffect(() => { params.then(({ slug: s }) => { setSlug(s); load(s); }); }, [params, load]);

  async function openPanel() {
    setBusy("panel");
    try {
      const r = await fetch(`/api/v1/companies/${encodeURIComponent(slug)}/panel-link`, { method: "POST", credentials: "same-origin" });
      if (r.ok) { window.location.assign((await r.json()).url); return; }
      toast(r.status === 503 ? "موتور حضور و غیاب به Hub وصل نیست (install.ps1 -WithEngine)." : "ورود به پنل ممکن نشد.", true);
    } catch { toast("اتصال برقرار نشد.", true); }
    setBusy(null);
  }
  async function sync() {
    setBusy("sync");
    try {
      const r = await fetch(`/api/v1/companies/${encodeURIComponent(slug)}/engine/resync`, { method: "POST", credentials: "same-origin" });
      if (r.ok) { toast("شرکت با موتور حضور همگام شد."); await load(slug); }
      else toast(r.status === 503 ? "موتور تنظیم نشده است." : "موتور در دسترس نیست یا پاسخ نداد؛ لاگ موتور را ببینید.", true);
    } catch { toast("اتصال برقرار نشد.", true); }
    setBusy(null);
  }

  if (failed) return <><PageHeader title="نمای کلی شرکت" /><ErrorState message="دریافت وضعیت شرکت ناموفق بود." onRetry={() => load(slug)} /></>;
  if (!data) return <><PageHeader title="نمای کلی شرکت" /><Skeleton kind="page" /></>;

  const base = `/c/${encodeURIComponent(slug)}/admin`;
  const engineOk = data.engine_status === "active";
  const steps: [boolean, string, string, string][] = [
    [data.bot_configured, "بات تلگرام آماده است", `${base}/bot`, "راه‌اندازی بات"],
    [data.first_member_invited, "اولین عضو دعوت شده است", `${base}/invitations`, "دعوت عضو"],
    [data.policy_tested, "سیاست حضور آزمایش شده است", `${base}/attendance-policy`, "آزمایش سیاست"],
    [engineOk, "موتور حضور و غیاب متصل است", "", ""],
  ];
  const done = steps.filter((s) => s[0]).length;

  return (
    <>
      <PageHeader title={data.name} sub={`پلن ${data.plan ?? "free"} · روش حضور: ${MODE_FA[data.attendance_mode] ?? data.attendance_mode}`}
        actions={<>
          <button type="button" className="btn primary" disabled={busy !== null} aria-busy={busy === "panel"} onClick={openPanel}><Icon name="attendance" size={16} /> پنل حضور و غیاب</button>
          {!engineOk && <button type="button" className="btn ghost" disabled={busy !== null} aria-busy={busy === "sync"} onClick={sync}><Icon name="live" size={16} /> اتصال به موتور</button>}
        </>} />

      <div className="stat-grid">
        <Stat icon="employees" tone="green" value={data.member_count.toLocaleString("fa-IR")} label="اعضای فعال" href={`${base}/members`} />
        <Stat icon="clock" tone="purple" value={MODE_FA[data.attendance_mode] ?? data.attendance_mode} label="روش حضور" href={`${base}/attendance-policy`} />
        <Stat icon="broadcast" tone={data.bot_configured ? "green" : "orange"} value={data.bot_configured ? "آماده" : "نیازمند راه‌اندازی"} label="بات تلگرام" href={`${base}/bot`} />
        <Stat icon="live" tone={engineOk ? "green" : data.engine_status === "suspended" ? "red" : "orange"} value={engineOk ? "متصل" : data.engine_status === "suspended" ? "معلق" : "متصل نیست"} label="موتور حضور و غیاب" />
      </div>

      <div className="grid-2">
        <Card title={`چک‌لیست راه‌اندازی (${done.toLocaleString("fa-IR")} از ${steps.length.toLocaleString("fa-IR")})`} primary={done < steps.length}>
          <div className="stack">
            <div className="range-bar" role="progressbar" aria-valuenow={done} aria-valuemax={steps.length} aria-label="پیشرفت راه‌اندازی" style={{ height: 8, borderRadius: 8, background: "var(--card-2)", overflow: "hidden" }}><div style={{ width: `${(done / steps.length) * 100}%`, height: "100%", background: "var(--accent)" }} /></div>
            {steps.map(([ok, label, href, cta]) => (
              <div key={label} className="header-actions" style={{ justifyContent: "space-between", alignItems: "center" }}>
                <span><Badge tone={ok ? "green" : "orange"} dot>{ok ? "انجام شد" : "در انتظار"}</Badge> {label}</span>
                {!ok && href ? <Link className="btn ghost small" href={href}>{cta}</Link> : null}
              </div>
            ))}
          </div>
        </Card>

        {data.usage ? (
          <Card title={`مصرف پلن (${data.plan})`}>
            <div className="stack">
              {Object.entries(data.usage).map(([key, u]) => {
                const pct = Math.min(100, Math.round((u.used / u.max) * 100)); const near = pct >= 80;
                return (
                  <div key={key}>
                    <div className="header-actions" style={{ justifyContent: "space-between" }}><span>{USAGE_LABEL[key] ?? key}</span><span>{u.used.toLocaleString("fa-IR")} / {u.max.toLocaleString("fa-IR")}{near ? (u.used >= u.max ? " — به سقف رسیده" : " — نزدیک سقف") : ""}</span></div>
                    <div role="progressbar" aria-valuenow={u.used} aria-valuemax={u.max} aria-label={USAGE_LABEL[key]} style={{ height: 8, borderRadius: 8, background: "var(--card-2)", overflow: "hidden", marginTop: 6 }}><div style={{ width: `${pct}%`, height: "100%", background: near ? "var(--red)" : "var(--accent)" }} /></div>
                  </div>
                );
              })}
            </div>
          </Card>
        ) : null}
      </div>
    </>
  );
}
