"use client";

import Link from "next/link";
import { type FormEvent, useEffect, useState } from "react";
import { Badge } from "@/components/ui/kit";
import { api } from "@/lib/api";

type Row = { email: string; status: "sent" | "failed" | "skipped"; reason?: string };
type Result = { results: Row[]; sent: number; failed: number; skipped: number; remaining_slots: number };
type Member = { id: string; name: string; role: string; status: string };
const ROLES: [string, string][] = [["employee", "کارمند"], ["manager", "سرپرست"], ["hr", "منابع انسانی"], ["admin", "مدیر"]];
const REASON: Record<string, string> = {
  invalid_email: "ایمیل معتبر نیست؛ شکل درست: name@company.com",
  already_member: "این فرد همین حالا عضو شرکت است.",
  already_invited: "برای این ایمیل دعوت فعال وجود دارد؛ از جدول «ارسال مجدد» را بزنید.",
  plan_limit: "سقف اعضای پلن پر است.",
};
const n = (v: number) => v.toLocaleString("fa-IR");
// ایمیل‌ها را از متن آزاد (ویرگول، نقطه‌ویرگول، خط جدید، فاصله، ستون CSV) بیرون می‌کشد
export const parseEmails = (text: string) => [...new Set(text.split(/[\s,;،؛]+/).map((s) => s.trim().toLowerCase()).filter(Boolean))];

export function InviteForm({ slug, onDone }: { slug: string; onDone?: () => void }) {
  const base = `/companies/${encodeURIComponent(slug)}`;
  const [managers, setManagers] = useState<Member[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<Result | null>(null);
  useEffect(() => { api<Member[]>(`${base}/members?limit=100&role=manager&member_status=active`).then(setManagers).catch(() => setManagers([])); }, [base]);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const emails = parseEmails(String(f.get("emails") ?? ""));
    if (!emails.length) return setError("حداقل یک ایمیل وارد کنید؛ چند ایمیل را با خط جدید یا ویرگول جدا کنید.");
    if (emails.length > 100) return setError("در هر بار حداکثر ۱۰۰ ایمیل؛ فهرست را به چند بخش تقسیم کنید.");
    setBusy(true); setError(""); setResult(null);
    try {
      const body = { emails, role: f.get("role"), department: String(f.get("department") ?? "").trim() || null, manager_member_id: f.get("manager") || null };
      setResult(await api<Result>(`${base}/invitations/bulk`, { method: "POST", json: body }));
      onDone?.();
    } catch (err) { setError(err instanceof Error ? err.message : "ارسال ناموفق بود."); } finally { setBusy(false); }
  }

  return (
    <form className="form" onSubmit={submit} noValidate>
      <label className="field"><span>ایمیل‌ها</span>
        <textarea name="emails" rows={4} dir="ltr" placeholder={"ali@company.com\nsara@company.com"} aria-describedby="inv-hint" />
        <small id="inv-hint" className="muted">هر ایمیل در یک خط، یا با ویرگول جدا کنید؛ می‌توانید ستون ایمیل فایل CSV را هم جای‌گذاری کنید.</small>
      </label>
      <div className="form-grid">
        <label className="field"><span>نقش</span><select name="role" defaultValue="employee">{ROLES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
        <label className="field"><span>دپارتمان (اختیاری)</span><input name="department" maxLength={80} placeholder="مثلاً مالی" /></label>
        <label className="field"><span>مدیر مستقیم (اختیاری)</span><select name="manager" defaultValue=""><option value="">بدون مدیر</option>{managers.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></label>
      </div>
      <button className="btn primary" type="submit" disabled={busy} aria-busy={busy}>{busy ? "در حال ارسال…" : "ارسال دعوت‌نامه"}</button>
      <p className="form-msg err" role="alert">{error}</p>
      {result && (
        <div role="status" aria-live="polite" className="form">
          <p>{n(result.sent)} دعوت ارسال شد{result.failed ? `، ${n(result.failed)} ارسال نشد` : ""}{result.skipped ? `، ${n(result.skipped)} ردشد` : ""}.</p>
          {result.failed > 0 && <p className="form-msg err">ارسال ایمیل برای برخی آدرس‌ها ناموفق بود (تنظیمات SMTP یا آدرس را بررسی کنید). آن‌ها در جدول با برچسب «ارسال نشد» مانده‌اند؛ پس از رفع مشکل «ارسال مجدد» را بزنید.</p>}
          {result.results.filter((r) => r.status !== "sent").map((r) => <div key={r.email} className="u-copy"><Badge tone={r.status === "failed" ? "red" : "orange"} dot>{r.status === "failed" ? "ارسال نشد" : "ردشد"}</Badge> <span dir="ltr">{r.email}</span> — {r.status === "failed" ? "ایمیل ارسال نشد؛ بعداً دوباره تلاش کنید." : REASON[r.reason ?? ""] ?? "قابل دعوت نیست."}</div>)}
          {result.results.some((r) => r.reason === "plan_limit") && <p>برای دعوت اعضای بیشتر <Link href={`/c/${encodeURIComponent(slug)}/admin/plan`}>پلن را ارتقا دهید</Link>.</p>}
        </div>
      )}
    </form>
  );
}
