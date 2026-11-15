"use client";

import Link from "next/link";
import { FormEvent, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Card, PageHeader, Skeleton } from "@/components/ui/kit";
import { Modal } from "@/components/ui/modal";
import { Tabs } from "@/components/ui/tabs";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/api";
import { useSlug } from "@/lib/use-slug";

type Member = { id: string; name: string; role: string; status: string };
type Tab = "general" | "ownership" | "danger";
const ROLE_FA: Record<string, string> = { admin: "مدیر", manager: "سرپرست", hr: "منابع انسانی", employee: "کارمند" };

export default function CompanySettingsPage({ params }: { params: Promise<{ slug: string }> }) {
  const slug = useSlug(params);
  const toast = useToast();
  const router = useRouter();
  const base = `/companies/${encodeURIComponent(slug)}`;
  const [tab, setTab] = useState<Tab>("general");
  const [members, setMembers] = useState<Member[] | null>(null);
  const [danger, setDanger] = useState<"suspend" | "delete" | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  useEffect(() => { api<Member[]>(`${base}/members`).then(setMembers).catch(() => setMembers([])); }, [base]);

  async function confirmed(e: FormEvent<HTMLFormElement>, run: (f: FormData) => Promise<void>) {
    e.preventDefault(); const f = new FormData(e.currentTarget);
    if (String(f.get("confirmation_slug")) !== slug) { setErr(`شناسه‌ی شرکت را دقیقاً «${slug}» تایپ کنید.`); return; }
    setErr(""); setBusy(true);
    try { await run(f); } catch (x) { setErr((x as Error).message); }
    setBusy(false);
  }
  const transfer = (e: FormEvent<HTMLFormElement>) => confirmed(e, async (f) => { await api(`${base}/transfer-ownership`, { method: "POST", json: { target_member_id: f.get("target_member_id"), confirmation_slug: f.get("confirmation_slug"), current_password: f.get("current_password") } }); toast("مالکیت منتقل شد؛ نقش شما اکنون «مدیر» است."); router.replace("/dashboard"); });
  const dangerous = (e: FormEvent<HTMLFormElement>) => confirmed(e, async (f) => { await api(danger === "suspend" ? `${base}/suspend` : base, { method: danger === "suspend" ? "POST" : "DELETE", json: { confirmation_slug: f.get("confirmation_slug"), current_password: f.get("current_password") } }); toast(danger === "suspend" ? "شرکت تعلیق شد." : "شرکت حذف شد."); router.replace("/dashboard"); });

  return (
    <>
      <PageHeader title="تنظیمات شرکت" sub="زبان و تم، انتقال مالکیت و عملیات حساس" />
      <Tabs label="بخش‌های تنظیمات" value={tab} onChange={setTab} items={[["general", "عمومی"], ["ownership", "انتقال مالکیت"], ["danger", "منطقه‌ی حساس"]]} />
      {tab === "general" && <Card title="زبان، تم و اعلان‌ها"><p className="muted u-copy">این گزینه‌ها در سطح حساب کاربری شما ذخیره می‌شوند و روی همه‌ی شرکت‌ها اعمال می‌شوند. تم را با دکمه‌ی بالای صفحه هم می‌توانید عوض کنید.</p><Link href="/dashboard/settings" className="btn ghost">رفتن به تنظیمات حساب</Link></Card>}
      {tab === "ownership" && (
        <Card title="انتقال مالکیت">
          {!members ? <Skeleton kind="settings" /> : (
            <form className="form" onSubmit={transfer}>
              <p className="muted u-copy">مالک جدید همه‌ی اختیارات شرکت را می‌گیرد و نقش شما «مدیر» می‌شود. این کار نیازمند رمز شماست.</p>
              <label className="field"><span>عضو مقصد</span><select name="target_member_id" required><option value="">انتخاب عضو…</option>{members.filter((m) => m.status === "active" && m.role !== "owner").map((m) => <option key={m.id} value={m.id}>{m.name} ({ROLE_FA[m.role] ?? m.role})</option>)}</select></label>
              <label className="field"><span>برای تأیید، شناسه‌ی شرکت را تایپ کنید: <b dir="ltr">{slug}</b></span><input name="confirmation_slug" required autoComplete="off" dir="ltr" /></label>
              <label className="field"><span>رمز فعلی شما</span><input name="current_password" type="password" required autoComplete="current-password" dir="ltr" /></label>
              <div className={`form-msg${err ? " err" : ""}`} role="alert">{err}</div>
              <div className="modal-actions"><button className="btn primary" type="submit" disabled={busy} aria-busy={busy}>انتقال مالکیت</button></div>
            </form>)}
        </Card>
      )}
      {tab === "danger" && (
        <Card title="منطقه‌ی حساس" className="card--danger">
          <p className="muted u-copy">«تعلیق» دسترسی همه‌ی اعضا را می‌بندد. «حذف شرکت» دائمی است و همه‌ی داده‌های وابسته پاک می‌شود.</p>
          <div className="header-actions"><button type="button" className="btn ghost" onClick={() => { setDanger("suspend"); setErr(""); }}>تعلیق شرکت</button><button type="button" className="btn danger" onClick={() => { setDanger("delete"); setErr(""); }}>حذف شرکت</button></div>
        </Card>
      )}
      {danger && (
        <Modal title={danger === "suspend" ? "تعلیق شرکت" : "حذف دائمی شرکت"} onClose={() => setDanger(null)}>
          <form className="form" onSubmit={dangerous}>
            <p className="muted u-copy">{danger === "suspend" ? "دسترسی اعضا تا فعال‌سازی دوباره‌ی پلتفرم بسته می‌شود." : "این کار قابل بازگشت نیست."}</p>
            <label className="field"><span>شناسه‌ی شرکت را تایپ کنید: <b dir="ltr">{slug}</b></span><input name="confirmation_slug" required autoComplete="off" dir="ltr" /></label>
            <label className="field"><span>رمز فعلی</span><input name="current_password" type="password" required autoComplete="current-password" dir="ltr" /></label>
            <div className={`form-msg${err ? " err" : ""}`} role="alert">{err}</div>
            <div className="modal-actions"><button className="btn danger" type="submit" disabled={busy} aria-busy={busy}>{danger === "suspend" ? "تعلیق" : "حذف دائمی"}</button><button type="button" className="btn ghost" onClick={() => setDanger(null)}>انصراف</button></div>
          </form>
        </Modal>
      )}
    </>
  );
}
