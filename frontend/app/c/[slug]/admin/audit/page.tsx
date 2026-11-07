"use client";

import { useEffect, useState } from "react";

type AuditEntry = { id: string; action: string; actor_id: string | null; created_at: string };
type Actor = { user_id?: string; name: string };
const PAGE_SIZE = 20;

export default function AuditPage({ params }: { params: Promise<{ slug: string }> }) {
  const [slug, setSlug] = useState("");
  const [entries, setEntries] = useState<AuditEntry[]>([]);
  const [actors, setActors] = useState<Actor[]>([]);
  const [action, setAction] = useState("");
  const [actor, setActor] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [offset, setOffset] = useState(0);
  const [error, setError] = useState("");
  useEffect(() => {
    params.then(({ slug: value }) => {
      setSlug(value);
      fetch(`/api/v1/companies/${encodeURIComponent(value)}/members?limit=100`).then((response) => response.ok ? response.json() : []).then(setActors);
    });
  }, [params]);
  useEffect(() => {
    if (!slug) return;
    const controller = new AbortController();
    const query = new URLSearchParams({ limit: String(PAGE_SIZE), offset: String(offset) });
    if (action) query.set("action", action);
    if (actor) query.set("actor_id", actor);
    if (fromDate) query.set("from_date", new Date(fromDate).toISOString());
    if (toDate) query.set("to_date", new Date(toDate).toISOString());
    fetch(`/api/v1/companies/${encodeURIComponent(slug)}/audit?${query}`, { signal: controller.signal })
      .then((response) => response.ok ? response.json() : Promise.reject())
      .then((rows: AuditEntry[]) => { setEntries(rows); setError(""); })
      .catch(() => { if (!controller.signal.aborted) setError("دریافت رویدادها ناموفق بود یا فیلتر تاریخ نامعتبر است."); });
    return () => controller.abort();
  }, [slug, action, actor, fromDate, toDate, offset]);

  const format = new Intl.DateTimeFormat("fa-IR-u-ca-persian", { dateStyle: "medium", timeStyle: "short" });
  return <main className="mx-auto max-w-4xl p-8">
    <h1 className="text-2xl font-bold">رویدادهای امنیتی و مدیریتی</h1>
    <div className="mt-5 flex flex-wrap gap-3 rounded border p-4">
      <label>نوع رویداد<input value={action} onChange={(event) => { setAction(event.target.value); setOffset(0); }} className="mt-2 block rounded border p-2" placeholder="company.updated" /></label>
      <label>انجام‌دهنده<select value={actor} onChange={(event) => { setActor(event.target.value); setOffset(0); }} className="mt-2 block rounded border p-2"><option value="">همه</option>{actors.filter((item) => item.user_id).map((item) => <option key={item.user_id} value={item.user_id}>{item.name}</option>)}</select></label>
      <label>از تاریخ<input type="datetime-local" value={fromDate} onChange={(event) => { setFromDate(event.target.value); setOffset(0); }} className="mt-2 block rounded border p-2" /></label>
      <label>تا تاریخ<input type="datetime-local" value={toDate} onChange={(event) => { setToDate(event.target.value); setOffset(0); }} className="mt-2 block rounded border p-2" /></label>
    </div>
    {error && <p role="alert" className="mt-4">{error}</p>}
    <ul className="mt-6 space-y-2">{entries.length ? entries.map((entry) => <li className="rounded border p-3" key={entry.id}><span>{entry.action}</span><time className="ms-3 text-sm text-slate-600" dateTime={entry.created_at}>{format.format(new Date(entry.created_at))}</time><span className="ms-3 text-sm">{actors.find((item) => item.user_id === entry.actor_id)?.name ?? "سیستم"}</span></li>) : <li className="rounded border p-3">رویدادی با این فیلتر پیدا نشد.</li>}</ul>
    <div className="mt-4 flex gap-3"><button type="button" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))} className="rounded border px-4 py-2 disabled:opacity-50">قبلی</button><button type="button" disabled={entries.length < PAGE_SIZE} onClick={() => setOffset(offset + PAGE_SIZE)} className="rounded border px-4 py-2 disabled:opacity-50">بعدی</button></div>
  </main>;
}
