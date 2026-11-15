"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { Icon } from "@/components/ui/icon";
import { Badge, EmptyState, ErrorState, PageHeader, Skeleton } from "@/components/ui/kit";
import { ConfirmDialog, Modal } from "@/components/ui/modal";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/api";
import { useSlug } from "@/lib/use-slug";

type Member = { id: string; name: string; email?: string; role: string; status: string; manager_id: string | null; telegram_connected: boolean };
const ROLES: [string, string][] = [["employee", "کارمند"], ["manager", "سرپرست"], ["hr", "منابع انسانی"], ["admin", "مدیر"]];
const ROLE_FA = Object.fromEntries([["owner", "مالک"], ...ROLES]);
const PAGE_SIZE = 20;

export default function MembersPage({ params }: { params: Promise<{ slug: string }> }) {
  const slug = useSlug(params);
  const toast = useToast();
  const base = `/companies/${encodeURIComponent(slug)}`;
  const [members, setMembers] = useState<Member[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [search, setSearch] = useState("");
  const [role, setRole] = useState("");
  const [status, setStatus] = useState("");
  const [offset, setOffset] = useState(0);
  const [inviting, setInviting] = useState(false);
  const [removing, setRemoving] = useState<Member | null>(null);

  const load = useCallback(() => {
    const q = new URLSearchParams({ limit: String(PAGE_SIZE), offset: String(offset) });
    if (search) q.set("search", search); if (role) q.set("role", role); if (status) q.set("member_status", status);
    setFailed(false);
    api<Member[]>(`${base}/members?${q}`).then(setMembers).catch(() => setFailed(true));
  }, [base, search, role, status, offset]);
  useEffect(() => { const t = setTimeout(load, search ? 250 : 0); return () => clearTimeout(t); }, [load, search]);

  async function act(promise: Promise<unknown>, ok = "تغییر ذخیره شد.") { try { await promise; toast(ok); load(); } catch (e) { toast((e as Error).message, true); } }
  async function invite(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); const f = new FormData(e.currentTarget);
    try { await api(`${base}/invitations`, { method: "POST", json: { email: f.get("email"), role: f.get("role") } }); toast("دعوت‌نامه به ایمیل عضو ارسال شد."); setInviting(false); }
    catch (err) { toast((err as Error).message, true); }
  }

  const count = (key: string, set: (v: string) => void, cur: string, opts: [string, string][]) => (
    <div className="chips" role="group" aria-label={key}>{opts.map(([v, l]) => <button key={v} type="button" className={`chip${cur === v ? " active" : ""}`} onClick={() => { set(v); setOffset(0); }}>{l}</button>)}</div>
  );

  return (
    <>
      <PageHeader title="اعضای شرکت" sub="مدیریت نقش، وضعیت و مدیر مستقیم اعضا"
        actions={<><a className="btn ghost" href={`/c/${encodeURIComponent(slug)}/admin/import`}><Icon name="inbox" size={16} /> ایمپورت گروهی</a><button type="button" className="btn primary" onClick={() => setInviting(true)}><Icon name="plus" size={16} /> دعوت عضو</button></>} />
      <div className="filters">
        <label className="field grow"><span>جستجوی نام</span><input type="search" value={search} onChange={(e) => { setSearch(e.target.value); setOffset(0); }} placeholder="نام عضو…" /></label>
      </div>
      {count("نقش", setRole, role, [["", "همه نقش‌ها"], ["owner", "مالک"], ...ROLES])}
      {count("وضعیت", setStatus, status, [["", "همه وضعیت‌ها"], ["active", "فعال"], ["suspended", "تعلیق‌شده"]])}
      {failed ? <ErrorState message="دریافت اعضا ناموفق بود." onRetry={load} /> : !members ? <Skeleton kind="table" /> : members.length === 0 ? <EmptyState icon="employees" message="عضوی پیدا نشد" hint="فیلترها را تغییر دهید یا عضو جدید دعوت کنید." /> : (
        <div className="card flush"><div className="table-wrap"><table>
          <thead><tr><th>نام</th><th>ایمیل</th><th>نقش</th><th>وضعیت</th><th>تلگرام</th><th>مدیر مستقیم</th><th /></tr></thead>
          <tbody>{members.map((m) => (
            <tr key={m.id}>
              <td><strong>{m.name}</strong></td><td dir="ltr">{m.email ?? "—"}</td>
              <td>{m.role === "owner" ? <Badge tone="purple">مالک</Badge> : <select aria-label={`نقش ${m.name}`} value={m.role} onChange={(e) => act(api(`${base}/members/id/${m.id}/role`, { method: "PATCH", json: { role: e.target.value } }))}>{ROLES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>}</td>
              <td>{m.status === "active" ? <Badge tone="green" dot>فعال</Badge> : <Badge tone="red" dot>تعلیق‌شده</Badge>}</td>
              <td>{m.telegram_connected ? <Badge tone="blue" dot>متصل</Badge> : <span className="muted">متصل نیست</span>}</td>
              <td><select aria-label={`مدیر ${m.name}`} value={m.manager_id ?? ""} onChange={(e) => act(api(`${base}/members/id/${m.id}/manager`, { method: "PATCH", json: { manager_id: e.target.value || null } }))}>
                <option value="">بدون مدیر</option>{members.filter((c) => c.id !== m.id && c.status === "active" && ["owner", "admin", "manager"].includes(c.role)).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></td>
              <td><div className="row-actions">{m.role !== "owner" && <>
                <button type="button" className="btn ghost small" onClick={() => act(api(`${base}/members/${m.id}/status`, { method: "PATCH", json: { status: m.status === "active" ? "suspended" : "active" } }), m.status === "active" ? "عضو تعلیق شد." : "عضو فعال شد.")}>{m.status === "active" ? "تعلیق" : "فعال‌سازی"}</button>
                <button type="button" className="btn danger small" onClick={() => setRemoving(m)}>حذف</button></>}</div></td>
            </tr>))}</tbody>
        </table></div></div>
      )}
      <div className="filters" style={{ marginTop: 12 }}>
        <button type="button" className="btn ghost" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}>قبلی</button>
        <button type="button" className="btn ghost" disabled={!members || members.length < PAGE_SIZE} onClick={() => setOffset(offset + PAGE_SIZE)}>بعدی</button>
      </div>
      {inviting && <Modal title="دعوت عضو جدید" onClose={() => setInviting(false)}>
        <form className="form" onSubmit={invite}>
          <label className="field"><span>ایمیل عضو</span><input required name="email" type="email" dir="ltr" placeholder="name@company.com" /></label>
          <label className="field"><span>نقش</span><select name="role" defaultValue="employee">{ROLES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
          <div className="modal-actions"><button className="btn primary" type="submit">ارسال دعوت</button><button type="button" className="btn ghost" onClick={() => setInviting(false)}>انصراف</button></div>
        </form></Modal>}
      {removing && <ConfirmDialog title={`حذف ${removing.name}`} danger confirmText="حذف عضو" message="عضو از شرکت حذف می‌شود و دسترسی‌اش قطع می‌گردد. این کار قابل بازگشت نیست." onClose={() => setRemoving(null)}
        onConfirm={async () => { await act(api(`${base}/members/id/${removing.id}`, { method: "DELETE" }), "عضو حذف شد."); setRemoving(null); }} />}
    </>
  );
}
