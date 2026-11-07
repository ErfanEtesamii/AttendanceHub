"use client";

import { FormEvent, useEffect, useState } from "react";

type Member = { id: string; name: string; email?: string; role: string; status: string; manager_id: string | null; telegram_connected: boolean };
const roles = [["employee", "کارمند"], ["manager", "مدیر"], ["hr", "منابع انسانی"], ["admin", "ادمین"]];
const PAGE_SIZE = 20;

export default function MembersPage({ params }: { params: Promise<{ slug: string }> }) {
  const [slug, setSlug] = useState("");
  const [members, setMembers] = useState<Member[]>([]);
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [offset, setOffset] = useState(0);
  const [refresh, setRefresh] = useState(0);
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(true);
  useEffect(() => { params.then(({ slug: value }) => setSlug(value)); }, [params]);
  useEffect(() => {
    if (!slug) return;
    const controller = new AbortController();
    const query = new URLSearchParams({ limit: String(PAGE_SIZE), offset: String(offset) });
    if (search) query.set("search", search);
    if (roleFilter) query.set("role", roleFilter);
    if (statusFilter) query.set("member_status", statusFilter);
    fetch(`/api/v1/companies/${encodeURIComponent(slug)}/members?${query}`, { signal: controller.signal })
      .then((response) => response.ok ? response.json() : Promise.reject())
      .then((rows: Member[]) => { setMembers(rows); setLoading(false); })
      .catch(() => { if (!controller.signal.aborted) { setMessage("دریافت اعضا ناموفق بود."); setLoading(false); } });
    return () => controller.abort();
  }, [slug, search, roleFilter, statusFilter, offset, refresh]);
  const base = `/api/v1/companies/${encodeURIComponent(slug)}`;
  const reload = () => setRefresh((value) => value + 1);

  async function invite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const response = await fetch(`${base}/invitations`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: form.get("email"), role: form.get("role") }) });
    setMessage(response.ok ? "دعوت‌نامه به ایمیل عضو ارسال شد." : "دعوت‌نامه ارسال نشد؛ نقش، ایمیل یا تنظیمات ارسال ایمیل را بررسی کنید.");
  }
  async function change(id: string, path: string, body: object | null, method = "PATCH") {
    const response = await fetch(`${base}/members/${path}`, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    setMessage(response.ok ? "تغییر ذخیره شد." : "تغییر انجام نشد؛ مجوز یا وضعیت عضو را بررسی کنید.");
    if (response.ok) reload();
  }

  return <main className="mx-auto max-w-5xl p-8">
    <h1 className="text-2xl font-bold">اعضای شرکت</h1>
    <form onSubmit={invite} className="mt-6 flex flex-wrap items-end gap-3 rounded border p-4"><label>ایمیل عضو<input required name="email" type="email" className="mt-2 block rounded border p-2" placeholder="name@example.com" /></label><label>نقش<select name="role" className="mt-2 block rounded border p-2">{roles.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label><button className="rounded bg-[var(--primary)] px-4 py-2 text-white">دعوت</button></form>
    <div className="mt-6 flex flex-wrap gap-3 rounded border p-4"><label>جستجوی نام<input value={search} onChange={(event) => { setSearch(event.target.value); setOffset(0); }} className="mt-2 block rounded border p-2" /></label><label>نقش<select value={roleFilter} onChange={(event) => { setRoleFilter(event.target.value); setOffset(0); }} className="mt-2 block rounded border p-2"><option value="">همه</option>{[["owner", "مالک"], ...roles].map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label><label>وضعیت<select value={statusFilter} onChange={(event) => { setStatusFilter(event.target.value); setOffset(0); }} className="mt-2 block rounded border p-2"><option value="">همه</option><option value="active">فعال</option><option value="suspended">تعلیق‌شده</option></select></label></div>
    {message && <p className="mt-3" role="status">{message}</p>}
    {loading ? <p className="mt-5" aria-busy="true">در حال دریافت اعضا…</p> : <div className="mt-6 overflow-x-auto rounded border"><table className="w-full text-right"><thead><tr className="border-b"><th className="p-3">نام</th><th>ایمیل</th><th>نقش</th><th>وضعیت</th><th>تلگرام</th><th>مدیر مستقیم</th><th>عملیات</th></tr></thead><tbody>{members.map((member) => <tr className="border-b" key={member.id}><td className="p-3">{member.name}</td><td dir="ltr">{member.email ?? "—"}</td><td>{member.role === "owner" ? "مالک" : <select aria-label={`نقش ${member.name}`} value={member.role} onChange={(event) => change(member.id, `id/${member.id}/role`, { role: event.target.value })} className="rounded border p-1">{roles.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>}</td><td>{member.status === "active" ? "فعال" : "تعلیق‌شده"}</td><td>{member.telegram_connected ? "متصل" : "متصل نیست"}</td><td><select aria-label={`مدیر ${member.name}`} value={member.manager_id ?? ""} onChange={(event) => change(member.id, `id/${member.id}/manager`, { manager_id: event.target.value || null })} className="max-w-36 rounded border p-1"><option value="">بدون مدیر</option>{members.filter((candidate) => candidate.id !== member.id && candidate.status === "active" && ["owner", "admin", "manager"].includes(candidate.role)).map((candidate) => <option key={candidate.id} value={candidate.id}>{candidate.name}</option>)}</select></td><td>{member.role !== "owner" && <div className="flex gap-2"><button type="button" onClick={() => change(member.id, `${member.id}/status`, { status: member.status === "active" ? "suspended" : "active" })} className="text-blue-700 underline">{member.status === "active" ? "تعلیق" : "فعال‌سازی"}</button><button type="button" onClick={() => { if (window.confirm(`عضو ${member.name} حذف شود؟`)) change(member.id, `id/${member.id}`, null, "DELETE"); }} className="text-red-700 underline">حذف</button></div>}</td></tr>)}</tbody></table>{members.length === 0 && <p className="p-4">عضوی با این فیلتر پیدا نشد.</p>}</div>}
    <div className="mt-4 flex gap-3"><button type="button" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))} className="rounded border px-4 py-2 disabled:opacity-50">قبلی</button><button type="button" disabled={members.length < PAGE_SIZE} onClick={() => setOffset(offset + PAGE_SIZE)} className="rounded border px-4 py-2 disabled:opacity-50">بعدی</button></div>
  </main>;
}
