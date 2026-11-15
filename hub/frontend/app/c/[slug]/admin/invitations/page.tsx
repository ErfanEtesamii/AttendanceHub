"use client";

import { useCallback, useEffect, useState } from "react";
import { Badge, EmptyState, ErrorState, PageHeader, Skeleton } from "@/components/ui/kit";
import { ConfirmDialog } from "@/components/ui/modal";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/api";
import { useSlug } from "@/lib/use-slug";

type Invitation = { id: string; email: string; role: string; expires_at: string; accepted_at: string | null };
const ROLE_FA: Record<string, string> = { owner: "مالک", admin: "مدیر", manager: "سرپرست", hr: "منابع انسانی", employee: "کارمند" };
const fa = (iso: string) => new Intl.DateTimeFormat("fa-IR-u-ca-persian", { dateStyle: "medium" }).format(new Date(iso));

export default function InvitationsPage({ params }: { params: Promise<{ slug: string }> }) {
  const slug = useSlug(params);
  const toast = useToast();
  const [items, setItems] = useState<Invitation[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [revoking, setRevoking] = useState<Invitation | null>(null);
  const load = useCallback(() => { setFailed(false); api<Invitation[]>(`/companies/${encodeURIComponent(slug)}/invitations`).then(setItems).catch(() => setFailed(true)); }, [slug]);
  useEffect(load, [load]);

  if (failed) return <><PageHeader title="دعوت‌نامه‌ها" /><ErrorState message="دریافت دعوت‌نامه‌ها ناموفق بود." onRetry={load} /></>;
  if (!items) return <><PageHeader title="دعوت‌نامه‌ها" /><Skeleton kind="table" /></>;
  const state = (i: Invitation) => i.accepted_at ? <Badge tone="green" dot>پذیرفته شد</Badge> : new Date(i.expires_at) < new Date() ? <Badge tone="red" dot>منقضی</Badge> : <Badge tone="orange" dot>در انتظار</Badge>;
  return (
    <>
      <PageHeader title="دعوت‌نامه‌ها" sub={`${items.length.toLocaleString("fa-IR")} دعوت‌نامه`} />
      {items.length === 0 ? <EmptyState icon="mail" message="دعوت‌نامه‌ای وجود ندارد" hint="از صفحه‌ی «اعضا» می‌توانید عضو جدید دعوت کنید." /> : (
        <div className="card flush"><div className="table-wrap"><table>
          <thead><tr><th>ایمیل</th><th>نقش</th><th>وضعیت</th><th>انقضا</th><th /></tr></thead>
          <tbody>{items.map((i) => (
            <tr key={i.id}><td dir="ltr">{i.email}</td><td><Badge tone="purple">{ROLE_FA[i.role] ?? i.role}</Badge></td><td>{state(i)}</td><td>{fa(i.expires_at)}</td>
              <td><div className="row-actions">{!i.accepted_at && <button type="button" className="btn danger small" onClick={() => setRevoking(i)}>ابطال</button>}</div></td></tr>
          ))}</tbody>
        </table></div></div>
      )}
      {revoking && <ConfirmDialog title="ابطال دعوت‌نامه" danger confirmText="ابطال دعوت" message={`دعوت‌نامه‌ی ${revoking.email} باطل می‌شود و لینک آن دیگر کار نمی‌کند.`} onClose={() => setRevoking(null)}
        onConfirm={async () => { try { await api(`/companies/${encodeURIComponent(slug)}/invitations/${revoking.id}`, { method: "DELETE" }); toast("دعوت‌نامه باطل شد."); setRevoking(null); load(); } catch (e) { toast((e as Error).message, true); } }} />}
    </>
  );
}
