"use client";

import { useEffect, useState } from "react";
import { Badge, Card, EmptyState, ErrorState, PageHeader, Skeleton } from "@/components/ui/kit";
import { api } from "@/lib/api";
import { useSlug } from "@/lib/use-slug";

type AuditEntry = { id: string; action: string; actor_id: string | null; created_at: string };
type Actor = { user_id?: string; name: string };
const PAGE_SIZE = 20;
const fmt = new Intl.DateTimeFormat("fa-IR-u-ca-persian", { dateStyle: "medium", timeStyle: "short" });

export default function AuditPage({ params }: { params: Promise<{ slug: string }> }) {
  const slug = useSlug(params);
  const [rows, setRows] = useState<AuditEntry[] | null>(null);
  const [actors, setActors] = useState<Actor[]>([]);
  const [action, setAction] = useState("");
  const [actor, setActor] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [offset, setOffset] = useState(0);
  const [error, setError] = useState("");
  const [tick, setTick] = useState(0);
  const base = `/companies/${encodeURIComponent(slug)}`;

  useEffect(() => { if (slug) api<Actor[]>(`${base}/members?limit=100`).then(setActors).catch(() => setActors([])); }, [slug, base]);
  useEffect(() => {
    if (!slug) return;
    const q = new URLSearchParams({ limit: String(PAGE_SIZE), offset: String(offset) });
    if (action) q.set("action", action);
    if (actor) q.set("actor_id", actor);
    if (from) q.set("from_date", new Date(from).toISOString());
    if (to) q.set("to_date", new Date(to).toISOString());
    let live = true;
    setRows(null);
    api<AuditEntry[]>(`${base}/audit?${q}`).then((r) => { if (live) { setRows(r); setError(""); } }).catch((e: Error) => { if (live) setError(e.message || "دریافت رویدادها ناموفق بود."); });
    return () => { live = false; };
  }, [slug, base, action, actor, from, to, offset, tick]);

  const nameOf = (id: string | null) => (id ? actors.find((a) => a.user_id === id)?.name ?? "—" : "سیستم");
  const reset = <T,>(set: (v: T) => void) => (v: T) => { set(v); setOffset(0); };

  return (
    <>
      <PageHeader title="گزارش رویدادها" sub="تغییرات امنیتی و مدیریتی شرکت" />
      <Card>
        <div className="form-grid">
          <label className="field"><span>نوع رویداد</span><input value={action} dir="ltr" placeholder="company.updated" onChange={(e) => reset(setAction)(e.target.value)} /></label>
          <label className="field"><span>انجام‌دهنده</span><select value={actor} onChange={(e) => reset(setActor)(e.target.value)}><option value="">همه</option>{actors.filter((a) => a.user_id).map((a) => <option key={a.user_id} value={a.user_id}>{a.name}</option>)}</select></label>
          <label className="field"><span>از تاریخ</span><input type="datetime-local" value={from} onChange={(e) => reset(setFrom)(e.target.value)} /></label>
          <label className="field"><span>تا تاریخ</span><input type="datetime-local" value={to} onChange={(e) => reset(setTo)(e.target.value)} /></label>
        </div>
      </Card>
      {error ? <ErrorState message={error} onRetry={() => { setError(""); setTick((t) => t + 1); }} /> : !rows ? <Skeleton kind="table" /> : rows.length === 0 ? <EmptyState icon="inbox" message="رویدادی پیدا نشد" hint="فیلترها را تغییر دهید." /> : (
        <Card flush>
          <div className="table-wrap"><table><thead><tr><th>رویداد</th><th>انجام‌دهنده</th><th>زمان</th></tr></thead>
            <tbody>{rows.map((r) => <tr key={r.id}><td><Badge tone="purple"><span dir="ltr">{r.action}</span></Badge></td><td>{nameOf(r.actor_id)}</td><td><time dateTime={r.created_at}>{fmt.format(new Date(r.created_at))}</time></td></tr>)}</tbody></table></div>
        </Card>
      )}
      <div className="header-actions">
        <button type="button" className="btn ghost" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}>قبلی</button>
        <button type="button" className="btn ghost" disabled={!rows || rows.length < PAGE_SIZE} onClick={() => setOffset(offset + PAGE_SIZE)}>بعدی</button>
      </div>
    </>
  );
}
