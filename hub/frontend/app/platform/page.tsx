"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Badge, Card, EmptyState, ErrorState, PageHeader, Skeleton, Stat } from "@/components/ui/kit";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/api";

type Overview = { name: string; companies: { total: number; active: number; pending_review: number; suspended: number }; plans: Record<string, number>; members: number; users: number; engine_sync_failed: number; plan_requests: number; recent: { name: string; slug: string; status: string; plan: string }[] };
type PlanRequest = { slug: string; name: string; current: string; requested: string };
const PLAN_FA: Record<string, string> = { free: "رایگان", team: "تیم", business: "سازمانی" };
const STATUS: Record<string, { tone: "green" | "orange" | "red"; label: string }> = { active: { tone: "green", label: "فعال" }, pending_review: { tone: "orange", label: "در انتظار بازبینی" }, suspended: { tone: "red", label: "معلق" } };
const n = (v: number) => v.toLocaleString("fa-IR");

export default function PlatformHome() {
  const toast = useToast();
  const [data, setData] = useState<Overview | null>(null);
  const [requests, setRequests] = useState<PlanRequest[]>([]);
  const [failed, setFailed] = useState(false);
  const load = useCallback(() => {
    setFailed(false);
    api<Overview>("/platform/overview").then(setData).catch(() => setFailed(true));
    api<PlanRequest[]>("/platform/plan-requests").then(setRequests).catch(() => setRequests([]));
  }, []);
  useEffect(load, [load]);

  async function approve(r: PlanRequest) {
    try { await api(`/platform/companies/${encodeURIComponent(r.slug)}/plan`, { method: "PATCH", json: { plan: r.requested } }); toast(`پلن «${r.name}» به ${PLAN_FA[r.requested]} تغییر کرد.`); load(); }
    catch (e) { toast((e as Error).message, true); }
  }

  if (failed) return <><PageHeader title="نمای کلی" /><ErrorState message="دریافت اطلاعات پلتفرم ناموفق بود." onRetry={load} /></>;
  if (!data) return <><PageHeader title="نمای کلی" /><Skeleton kind="cards" /></>;
  const attention = data.companies.pending_review + data.engine_sync_failed + requests.length;
  return (
    <>
      <PageHeader title={`خوش آمدید، ${data.name}`} sub="شما مالک سیستم هستید؛ همه‌ی شرکت‌ها، پلن‌ها، بات‌ها و تنظیمات در دسترس شماست." actions={<Link className="btn primary" href="/platform/companies">مدیریت شرکت‌ها</Link>} />
      <div className="stat-grid">
        <Stat icon="leave" tone="purple" value={n(data.companies.total)} label="شرکت" hint={`${n(data.companies.active)} فعال`} href="/platform/companies" />
        <Stat icon="employees" tone="green" value={n(data.members)} label="عضو فعال" hint={`${n(data.users)} حساب کاربری`} />
        <Stat icon="inbox" tone="orange" value={n(data.companies.pending_review)} label="در انتظار بازبینی" href="/platform/companies?status=pending_review" />
        <Stat icon="wallet" tone="blue" value={n(requests.length)} label="درخواست ارتقا" />
      </div>
      <div className="grid-2">
        <Card title="نیازمند توجه شما" primary={attention > 0}>
          {attention === 0 ? <p className="muted">همه چیز مرتب است؛ موردی منتظر شما نیست. 🎉</p> : (
            <div className="stack">
              {data.companies.pending_review > 0 && <div><Badge tone="orange" dot>{n(data.companies.pending_review)} شرکت</Badge> منتظر بازبینی است. <Link href="/platform/companies?status=pending_review">بازبینی</Link></div>}
              {data.engine_sync_failed > 0 && <div><Badge tone="red" dot>{n(data.engine_sync_failed)} شرکت</Badge> همگام‌سازی با موتور ناموفق بوده است. <Link href="/platform/companies">بررسی</Link></div>}
              {requests.map((r) => (
                <div key={r.slug} className="header-actions" style={{ justifyContent: "space-between", alignItems: "center" }}>
                  <span><b>{r.name}</b> درخواست پلن <Badge tone="purple">{PLAN_FA[r.requested]}</Badge> داده (فعلی: {PLAN_FA[r.current]})</span>
                  <button type="button" className="btn primary small" onClick={() => approve(r)}>تأیید و اعمال</button>
                </div>
              ))}
            </div>
          )}
        </Card>
        <Card title="پلن‌ها">
          <div className="stack">{Object.keys(PLAN_FA).map((p) => <div key={p} className="header-actions" style={{ justifyContent: "space-between" }}><span>{PLAN_FA[p]}</span><Badge tone="purple">{n(data.plans[p] ?? 0)} شرکت</Badge></div>)}</div>
        </Card>
      </div>
      <Card title="تازه‌ترین شرکت‌ها" flush>
        {data.recent.length === 0 ? <EmptyState icon="leave" message="هنوز شرکتی ثبت نشده است" /> : (
          <div className="table-wrap"><table><thead><tr><th>شرکت</th><th>پلن</th><th>وضعیت</th><th /></tr></thead>
            <tbody>{data.recent.map((c) => <tr key={c.slug}><td>{c.name} <span dir="ltr" className="muted">({c.slug})</span></td><td>{PLAN_FA[c.plan]}</td><td><Badge tone={STATUS[c.status]?.tone} dot>{STATUS[c.status]?.label ?? c.status}</Badge></td><td><Link className="btn ghost small" href={`/platform/companies/${encodeURIComponent(c.slug)}`}>مدیریت</Link></td></tr>)}</tbody></table></div>
        )}
      </Card>
    </>
  );
}
