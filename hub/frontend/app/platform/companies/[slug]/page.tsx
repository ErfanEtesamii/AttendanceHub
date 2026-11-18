"use client";

import Link from "next/link";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { Badge, Card, ErrorState, PageHeader, Skeleton } from "@/components/ui/kit";
import { ConfirmDialog } from "@/components/ui/modal";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/api";
import { enterPanel } from "@/lib/enter-panel";
import { useSlug } from "@/lib/use-slug";

type Limits = { max_members: number; max_ip_ranges: number; max_geofences: number };
type Detail = {
  name: string; slug: string; status: string; plan: string; created_at: string; owner: { name: string; email: string } | null; engine: string;
  usage: { members: number; pending_invitations: number; ip_ranges: number; geofences: number };
  limits: { plan: Limits; overrides: Partial<Limits>; effective: Limits };
  bot: { mode: string; status: string; username: string | null } | null;
  events: { action: string; at: string; by: string | null }[];
};
const PLAN_FA: Record<string, string> = { free: "رایگان", team: "تیم", business: "سازمانی" };
const STATUS: Record<string, { tone: "green" | "orange" | "red"; label: string }> = { active: { tone: "green", label: "فعال" }, pending_review: { tone: "orange", label: "در انتظار بازبینی" }, suspended: { tone: "red", label: "معلق" } };
const EVENT_FA: Record<string, string> = { "company.plan_changed": "تغییر پلن", "company.status_updated": "تغییر وضعیت", "platform.limits_changed": "تغییر سقف‌ها", "platform.panel_entered": "ورود مالک سیستم به پنل", "engine.synced": "همگام‌سازی موتور", "engine.sync_failed": "خطای همگام‌سازی موتور", "invitation.created": "دعوت عضو", "invitation.bulk_created": "دعوت گروهی", "invitation.accepted": "پذیرش دعوت", "plan.upgrade_requested": "درخواست ارتقا" };
const LIMIT_FIELDS: [keyof Limits, string, keyof Detail["usage"]][] = [["max_members", "سقف اعضا", "members"], ["max_ip_ranges", "رنج‌های IP", "ip_ranges"], ["max_geofences", "محدوده‌های جغرافیایی", "geofences"]];
const n = (v: number) => v.toLocaleString("fa-IR");
const fa = (iso: string) => new Intl.DateTimeFormat("fa-IR-u-ca-persian", { dateStyle: "medium", timeStyle: "short" }).format(new Date(iso));

export default function PlatformCompany({ params }: { params: Promise<{ slug: string }> }) {
  const slug = useSlug(params);
  const toast = useToast();
  const base = `/platform/companies/${encodeURIComponent(slug)}`;
  const [d, setD] = useState<Detail | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<null | "suspend" | "remove-bot">(null);
  const load = useCallback(() => { setFailed(false); api<Detail>(base).then(setD).catch(() => setFailed(true)); }, [base]);
  useEffect(() => { if (slug) load(); }, [slug, load]);

  const run = async (fn: () => Promise<unknown>, ok: string) => { setBusy(true); try { await fn(); toast(ok); load(); } catch (e) { toast((e as Error).message, true); } finally { setBusy(false); } };
  const header = <PageHeader title={d?.name ?? "شرکت"} sub={<span dir="ltr">{slug}</span>} actions={<Link className="btn ghost" href="/platform/companies">همه‌ی شرکت‌ها</Link>} />;
  if (failed) return <>{header}<ErrorState message="دریافت اطلاعات شرکت ناموفق بود." onRetry={load} /></>;
  if (!d) return <>{header}<Skeleton kind="cards" /></>;

  const adminBase = `/c/${encodeURIComponent(slug)}/admin`;
  const st = STATUS[d.status];
  async function saveLimits(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const body: Record<string, number | null> = {};
    for (const [key] of LIMIT_FIELDS) { const v = String(f.get(key) ?? "").trim(); body[key] = v === "" ? null : Number(v); }
    await run(() => api(`${base}/limits`, { method: "PATCH", json: body }), "سقف‌ها ذخیره شد.");
  }
  return (
    <>
      {header}
      <Card title="دسترسی سریع" primary>
        <div className="header-actions">
          {d.status === "active" && <button type="button" className="btn primary" disabled={busy} onClick={() => enterPanel(slug, toast)}>ورود به پنل حضور و غیاب</button>}
          <Link className="btn ghost" href={adminBase}>مدیریت شرکت</Link>
          <Link className="btn ghost" href={`${adminBase}/members`}>اعضا</Link>
          <Link className="btn ghost" href={`${adminBase}/bot`}>بات‌ها</Link>
          <Link className="btn ghost" href={`${adminBase}/settings`}>تنظیمات</Link>
          <Link className="btn ghost" href={`${adminBase}/audit`}>گزارش رویدادها</Link>
        </div>
        <p className="muted">شما در همه‌ی بخش‌های این شرکت نقش مالک را دارید، بدون اینکه عضو آن شده باشید.</p>
      </Card>
      <div className="grid-2">
        <Card title="وضعیت و مالک">
          <div className="stack">
            <div><Badge tone={st?.tone} dot>{st?.label ?? d.status}</Badge> <Badge tone="purple">{PLAN_FA[d.plan]}</Badge> {d.engine === "failed" && <Badge tone="red" dot>خطای موتور</Badge>}</div>
            <div className="muted">مالک: {d.owner ? `${d.owner.name} — ${d.owner.email}` : "—"}</div>
            <div className="muted">ثبت: {fa(d.created_at)}</div>
            <div className="header-actions">
              {d.status === "pending_review" && <button type="button" className="btn primary" disabled={busy} onClick={() => run(() => api(`${base}/status`, { method: "PATCH", json: { status: "active" } }), "شرکت تأیید شد.")}>تأیید شرکت</button>}
              {d.status === "suspended" && <button type="button" className="btn primary" disabled={busy} onClick={() => run(() => api(`${base}/status`, { method: "PATCH", json: { status: "active" } }), "شرکت فعال شد.")}>فعال‌سازی</button>}
              {d.status === "active" && <button type="button" className="btn danger" disabled={busy} onClick={() => setConfirm("suspend")}>تعلیق شرکت</button>}
            </div>
          </div>
        </Card>
        <Card title="بات‌ها">
          <div className="stack">
            <div className="muted">بات فعلی: {d.bot ? (d.bot.mode === "dedicated" ? `اختصاصی${d.bot.username ? ` (@${d.bot.username})` : ""}` : "مشترک") : "تنظیم نشده"} — وضعیت: {d.bot?.status === "ready" ? "آماده" : d.bot?.status === "broken" ? "نیازمند اقدام" : "تنظیم‌نشده"}</div>
            <div className="header-actions">
              <Link className="btn ghost" href={`${adminBase}/bot`}>مدیریت بات تلگرام</Link>
              <button type="button" className="btn ghost" disabled title="پشتیبانی از «بله» هنوز پیاده نشده است">بات بله (به‌زودی)</button>
              {d.bot?.mode === "dedicated" && <button type="button" className="btn danger" disabled={busy} onClick={() => setConfirm("remove-bot")}>حذف بات اختصاصی</button>}
            </div>
            <small className="muted">حذف بات اختصاصی شرکت را به بات مشترک برمی‌گرداند.</small>
          </div>
        </Card>
      </div>
      <Card title="پلن و سقف‌ها">
        <div className="stack">
          <div className="header-actions">
            <label className="field"><span>پلن</span><select value={d.plan} disabled={busy} onChange={(e) => run(() => api(`${base}/plan`, { method: "PATCH", json: { plan: e.target.value } }), "پلن تغییر کرد.")}>{Object.keys(PLAN_FA).map((p) => <option key={p} value={p}>{PLAN_FA[p]}</option>)}</select></label>
          </div>
          <p className="muted">برای افزودن یا کاستن ظرفیت روی پلن، سقف را بنویسید؛ خالی بگذارید تا مقدار خود پلن اعمال شود. کمتر از مصرف فعلی پذیرفته نمی‌شود.</p>
          <form className="form" onSubmit={saveLimits}>
            <div className="form-grid">
              {LIMIT_FIELDS.map(([key, label, usageKey]) => (
                <label className="field" key={key}><span>{label} <small className="muted">(پلن: {n(d.limits.plan[key])} · مصرف: {n(d.usage[usageKey] + (key === "max_members" ? d.usage.pending_invitations : 0))})</small></span>
                  <input name={key} type="number" min={1} defaultValue={d.limits.overrides[key] ?? ""} placeholder={String(d.limits.plan[key])} /></label>
              ))}
            </div>
            <button className="btn primary" type="submit" disabled={busy}>ذخیره‌ی سقف‌ها</button>
          </form>
        </div>
      </Card>
      <Card title="رویدادهای اخیر" flush>
        {d.events.length === 0 ? <p className="muted" style={{ padding: 16 }}>رویدادی ثبت نشده است.</p> : (
          <div className="table-wrap"><table><thead><tr><th>رویداد</th><th>توسط</th><th>زمان</th></tr></thead><tbody>{d.events.map((e, i) => <tr key={i}><td>{EVENT_FA[e.action] ?? e.action}</td><td>{e.by ?? "—"}</td><td>{fa(e.at)}</td></tr>)}</tbody></table></div>
        )}
      </Card>
      {confirm === "suspend" && <ConfirmDialog title="تعلیق شرکت" danger confirmText="تعلیق" message={`با تعلیق «${d.name}» اعضای آن دیگر نمی‌توانند وارد شوند و موتور هم معلق می‌شود.`} onClose={() => setConfirm(null)} onConfirm={async () => { setConfirm(null); await run(() => api(`${base}/status`, { method: "PATCH", json: { status: "suspended" } }), "شرکت معلق شد."); }} />}
      {confirm === "remove-bot" && <ConfirmDialog title="حذف بات اختصاصی" danger confirmText="حذف بات" message={`بات اختصاصی «${d.name}» حذف و شرکت به بات مشترک برگردانده می‌شود.`} onClose={() => setConfirm(null)} onConfirm={async () => { setConfirm(null); await run(() => api(`/companies/${encodeURIComponent(slug)}/bot`, { method: "DELETE" }), "بات اختصاصی حذف شد."); }} />}
    </>
  );
}
