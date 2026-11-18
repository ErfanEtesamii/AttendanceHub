"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { InviteForm } from "@/components/invite-form";
import { Badge, Card, EmptyState, ErrorState, PageHeader, Skeleton } from "@/components/ui/kit";
import { ConfirmDialog } from "@/components/ui/modal";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/api";
import { useSlug } from "@/lib/use-slug";

type Invitation = { id: string; email: string; role: string; status: "pending" | "accepted" | "expired" | "revoked"; delivery_status: "sent" | "failed"; department: string | null; expires_at: string; last_sent_at: string | null; send_count: number; invited_by: string | null };
const ROLE_FA: Record<string, string> = { owner: "مالک", admin: "مدیر", manager: "سرپرست", hr: "منابع انسانی", employee: "کارمند" };
const fa = (iso: string) => new Intl.DateTimeFormat("fa-IR-u-ca-persian", { dateStyle: "medium" }).format(new Date(iso));

function State({ i }: { i: Invitation }) {
  if (i.status === "accepted") return <Badge tone="green" dot>پذیرفته شد</Badge>;
  if (i.status === "revoked") return <Badge dot>لغو شد</Badge>;
  if (i.status === "expired") return <Badge tone="red" dot>منقضی</Badge>;
  return i.delivery_status === "failed" ? <Badge tone="red" dot>ارسال نشد</Badge> : <Badge tone="orange" dot>ارسال‌شده، در انتظار پذیرش</Badge>;
}

export default function InvitationsPage({ params }: { params: Promise<{ slug: string }> }) {
  const slug = useSlug(params);
  const toast = useToast();
  const base = `/companies/${encodeURIComponent(slug)}`;
  const [items, setItems] = useState<Invitation[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [revoking, setRevoking] = useState<Invitation | null>(null);
  const load = useCallback(() => { setFailed(false); api<Invitation[]>(`${base}/invitations`).then(setItems).catch(() => setFailed(true)); }, [base]);
  useEffect(() => { if (slug) load(); }, [slug, load]);

  async function resend(i: Invitation) {
    try {
      const r = await api<{ delivery: string }>(`${base}/invitations/${i.id}/resend`, { method: "POST" });
      toast(r.delivery === "sent" ? "دعوت‌نامه دوباره ارسال شد؛ لینک قبلی دیگر کار نمی‌کند." : "ارسال هنوز ناموفق است؛ تنظیمات ایمیل را بررسی کنید.", r.delivery !== "sent");
      load();
    } catch (e) { toast((e as Error).message.includes("زیاد") ? "برای ارسال مجدد کمی صبر کنید (حداقل یک دقیقه فاصله لازم است)." : (e as Error).message, true); }
  }

  const header = <PageHeader title="دعوت‌نامه‌ها" sub="کارمندان را با ایمیل دعوت کنید؛ حساب‌شان هنگام پذیرش ساخته می‌شود" actions={<Link className="btn ghost" href={`/c/${encodeURIComponent(slug)}/admin/import`}>ایمپورت از فایل</Link>} />;
  if (failed) return <>{header}<ErrorState message="دریافت دعوت‌نامه‌ها ناموفق بود." onRetry={load} /></>;
  if (!items) return <>{header}<Skeleton kind="table" /></>;
  const failedCount = items.filter((i) => i.status === "pending" && i.delivery_status === "failed").length;
  return (
    <>
      {header}
      <Card title="دعوت کارمند"><InviteForm slug={slug} onDone={load} /></Card>
      {failedCount > 0 && <Card><p role="alert" className="form-msg err">ایمیل {failedCount.toLocaleString("fa-IR")} دعوت ارسال نشده است. پس از بررسی تنظیمات ایمیل (SMTP) در ردیف آن‌ها «ارسال مجدد» را بزنید.</p></Card>}
      {items.length === 0 ? <EmptyState icon="mail" message="هنوز کسی را دعوت نکرده‌اید" hint="ایمیل کارمندان را در کادر بالا بنویسید؛ هر کدام لینک ساخت حساب دریافت می‌کنند." /> : (
        <div className="card flush"><div className="table-wrap"><table>
          <thead><tr><th>ایمیل</th><th>نقش</th><th>وضعیت</th><th>انقضا</th><th /></tr></thead>
          <tbody>{items.map((i) => (
            <tr key={i.id}>
              <td dir="ltr">{i.email}{i.department ? <small className="muted"> · {i.department}</small> : null}</td>
              <td><Badge tone="purple">{ROLE_FA[i.role] ?? i.role}</Badge></td>
              <td><State i={i} /></td>
              <td>{i.status === "pending" || i.status === "expired" ? fa(i.expires_at) : "—"}</td>
              <td><div className="row-actions">
                {(i.status === "pending" || i.status === "expired") && <button type="button" className="btn ghost small" onClick={() => resend(i)}>ارسال مجدد</button>}
                {(i.status === "pending" || i.status === "expired") && <button type="button" className="btn danger small" onClick={() => setRevoking(i)}>لغو</button>}
              </div></td>
            </tr>
          ))}</tbody>
        </table></div></div>
      )}
      {revoking && <ConfirmDialog title="لغو دعوت‌نامه" danger confirmText="لغو دعوت" message={`دعوت‌نامه‌ی ${revoking.email} لغو می‌شود و لینک آن دیگر کار نمی‌کند.`} onClose={() => setRevoking(null)}
        onConfirm={async () => { try { await api(`${base}/invitations/${revoking.id}`, { method: "DELETE" }); toast("دعوت‌نامه لغو شد."); setRevoking(null); load(); } catch (e) { toast((e as Error).message, true); } }} />}
    </>
  );
}
