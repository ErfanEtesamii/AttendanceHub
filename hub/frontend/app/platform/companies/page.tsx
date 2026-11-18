"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useState } from "react";
import { Badge, Card, EmptyState, ErrorState, PageHeader, Skeleton } from "@/components/ui/kit";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/api";
import { enterPanel } from "@/lib/enter-panel";

type Row = { name: string; slug: string; status: string; plan: string; members: number; max_members: number; custom_limits: boolean; owner: { name: string; email: string } | null; bot: { mode: string; status: string } | null; engine: "ok" | "failed" | "unknown" };
const PLAN_FA: Record<string, string> = { free: "رایگان", team: "تیم", business: "سازمانی" };
const STATUS: Record<string, { tone: "green" | "orange" | "red"; label: string }> = { active: { tone: "green", label: "فعال" }, pending_review: { tone: "orange", label: "در انتظار بازبینی" }, suspended: { tone: "red", label: "معلق" } };
const n = (v: number) => v.toLocaleString("fa-IR");

function Companies() {
  const toast = useToast();
  const params = useSearchParams();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState(params.get("status") ?? "");
  const [busy, setBusy] = useState<string | null>(null);
  const load = useCallback(() => {
    setFailed(false);
    const q = new URLSearchParams(); if (search) q.set("search", search); if (status) q.set("status", status);
    api<Row[]>(`/platform/companies?${q}`).then(setRows).catch(() => setFailed(true));
  }, [search, status]);
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t); }, [load]);

  return (
    <>
      <PageHeader title="شرکت‌ها" sub={rows ? `${n(rows.length)} شرکت` : undefined} />
      <Card>
        <div className="form-grid">
          <label className="field"><span>جست‌وجو</span><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="نام یا شناسه‌ی شرکت" /></label>
          <label className="field"><span>وضعیت</span><select value={status} onChange={(e) => setStatus(e.target.value)}><option value="">همه</option><option value="active">فعال</option><option value="pending_review">در انتظار بازبینی</option><option value="suspended">معلق</option></select></label>
        </div>
      </Card>
      {failed ? <ErrorState message="دریافت شرکت‌ها ناموفق بود." onRetry={load} /> : !rows ? <Skeleton kind="table" /> : rows.length === 0 ? <EmptyState icon="inbox" message="شرکتی پیدا نشد" hint="فیلترها را تغییر دهید." /> : (
        <Card flush>
          <div className="table-wrap"><table>
            <thead><tr><th>شرکت</th><th>مالک</th><th>پلن</th><th>اعضا</th><th>وضعیت</th><th>بات</th><th>موتور</th><th /></tr></thead>
            <tbody>{rows.map((c) => (
              <tr key={c.slug}>
                <td><Link href={`/platform/companies/${encodeURIComponent(c.slug)}`}><b>{c.name}</b></Link><div dir="ltr" className="muted">{c.slug}</div></td>
                <td>{c.owner ? <>{c.owner.name}<div dir="ltr" className="muted">{c.owner.email}</div></> : "—"}</td>
                <td><Badge tone="purple">{PLAN_FA[c.plan]}</Badge>{c.custom_limits && <> <Badge tone="blue">سفارشی</Badge></>}</td>
                <td>{n(c.members)} / {n(c.max_members)}</td>
                <td><Badge tone={STATUS[c.status]?.tone} dot>{STATUS[c.status]?.label ?? c.status}</Badge></td>
                <td>{c.bot ? (c.bot.mode === "dedicated" ? "اختصاصی" : "مشترک") : "—"}</td>
                <td>{c.engine === "ok" ? <Badge tone="green" dot>متصل</Badge> : c.engine === "failed" ? <Badge tone="red" dot>خطا</Badge> : <Badge dot>نامشخص</Badge>}</td>
                <td><div className="row-actions">
                  <Link className="btn ghost small" href={`/platform/companies/${encodeURIComponent(c.slug)}`}>مدیریت</Link>
                  {c.status === "active" && <button type="button" className="btn primary small" disabled={busy === c.slug} aria-busy={busy === c.slug} onClick={async () => { setBusy(c.slug); if (!(await enterPanel(c.slug, toast))) setBusy(null); }}>پنل حضور</button>}
                </div></td>
              </tr>))}</tbody></table></div>
        </Card>
      )}
    </>
  );
}
export default function CompaniesPage() { return <Suspense fallback={<Skeleton kind="table" />}><Companies /></Suspense>; }
