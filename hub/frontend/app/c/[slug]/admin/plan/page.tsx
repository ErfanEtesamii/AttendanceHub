"use client";

import { useEffect, useState } from "react";
import { Badge, Card, ErrorState, PageHeader, Skeleton } from "@/components/ui/kit";
import { ConfirmDialog } from "@/components/ui/modal";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/api";
import { useSlug } from "@/lib/use-slug";

type Limits = { max_members: number; max_ip_ranges: number; max_geofences: number };
type PlanInfo = { plan: string; requested: string | null; plans: Record<string, Limits>; usage: { members: { used: number; max: number }; ip_ranges: { used: number; max: number }; geofences: { used: number; max: number } } };
const NAME: Record<string, string> = { free: "رایگان", team: "تیم", business: "سازمانی" };
const ORDER = ["free", "team", "business"];
const n = (v: number) => v.toLocaleString("fa-IR");

function Meter({ label, used, max }: { label: string; used: number; max: number }) {
  const pct = Math.min(100, Math.round((used / max) * 100));
  return (
    <div className="field">
      <span>{label}: <b>{n(used)}</b> از {n(max)}</span>
      <div style={{ height: 8, borderRadius: 99, background: "var(--border)" }} role="progressbar" aria-valuenow={used} aria-valuemax={max} aria-label={label}>
        <div style={{ width: `${pct}%`, height: "100%", borderRadius: 99, background: pct >= 90 ? "var(--red)" : pct >= 70 ? "var(--orange)" : "var(--green)" }} />
      </div>
    </div>
  );
}

export default function PlanPage({ params }: { params: Promise<{ slug: string }> }) {
  const slug = useSlug(params);
  const toast = useToast();
  const [info, setInfo] = useState<PlanInfo | null>(null);
  const [error, setError] = useState("");
  const [target, setTarget] = useState<string | null>(null);
  const load = () => api<PlanInfo>(`/companies/${encodeURIComponent(slug)}/plan`).then((d) => { setInfo(d); setError(""); }).catch((e: Error) => setError(e.message));
  useEffect(() => { if (slug) load(); }, [slug]); // eslint-disable-line react-hooks/exhaustive-deps

  async function request(plan: string) {
    try { await api(`/companies/${encodeURIComponent(slug)}/plan-request`, { method: "POST", json: { plan } }); toast("درخواست ارتقا ثبت شد؛ پس از بررسی، پلن فعال می‌شود."); setTarget(null); load(); }
    catch (e) { toast((e as Error).message, true); setTarget(null); }
  }

  if (error) return <ErrorState message={error} onRetry={load} />;
  if (!info) return <Skeleton kind="settings" />;
  const cur = ORDER.indexOf(info.plan);
  return (
    <>
      <PageHeader title="پلن و ارتقا" sub="مصرف فعلی و پلن‌های موجود" actions={<Badge tone="purple">پلن فعلی: {NAME[info.plan] ?? info.plan}</Badge>} />
      <Card title="مصرف فعلی">
        <div className="form">
          <Meter label="اعضا (فعال و دعوت‌شده)" used={info.usage.members.used} max={info.usage.members.max} />
          <Meter label="محدوده‌ی IP" used={info.usage.ip_ranges.used} max={info.usage.ip_ranges.max} />
          <Meter label="محدوده‌ی جغرافیایی" used={info.usage.geofences.used} max={info.usage.geofences.max} />
        </div>
      </Card>
      {info.requested && <Card><p role="status">درخواست ارتقا به پلن «{NAME[info.requested]}» ثبت شده و در انتظار بررسی است.</p></Card>}
      <div className="form-grid">
        {ORDER.map((p, i) => {
          const l = info.plans[p]; const isCur = p === info.plan; const up = i > cur;
          return (
            <Card key={p} title={NAME[p]} primary={isCur}>
              <ul className="u-copy"><li>تا {n(l.max_members)} عضو</li><li>{n(l.max_ip_ranges)} محدوده‌ی IP</li><li>{n(l.max_geofences)} محدوده‌ی جغرافیایی</li></ul>
              {isCur ? <Badge tone="green" dot>پلن شما</Badge> : up ? <button type="button" className="btn primary" disabled={info.requested === p} onClick={() => setTarget(p)}>{info.requested === p ? "در انتظار بررسی" : `درخواست ارتقا به ${NAME[p]}`}</button> : <span className="muted">پایین‌تر از پلن فعلی</span>}
            </Card>
          );
        })}
      </div>
      <p className="muted u-copy">پرداخت آنلاین هنوز فعال نیست. درخواست شما به مدیر پلتفرم می‌رسد و پس از بررسی، پلن بدون قطعی فعال می‌شود.</p>
      {target && <ConfirmDialog title="درخواست ارتقا" message={`ارتقا به پلن «${NAME[target]}» درخواست شود؟`} confirmText="ثبت درخواست" onConfirm={() => request(target)} onClose={() => setTarget(null)} />}
    </>
  );
}
