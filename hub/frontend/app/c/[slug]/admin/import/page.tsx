"use client";

import { useState } from "react";
import { Badge, Card, PageHeader } from "@/components/ui/kit";
import { Icon } from "@/components/ui/icon";
import { useToast } from "@/components/ui/toast";
import { useSlug } from "@/lib/use-slug";

type Row = { line: number; email: string; name: string; role: string; error: string | null };
type Preview = { rows: Row[]; summary: { total: number; valid: number; invalid: number } };

const ROW_ERRORS: Record<string, string> = {
  invalid_email: "ایمیل نامعتبر",
  invalid_role: "نقش نامعتبر",
  role_not_allowed: "نقش بالاتر از دسترسی شما",
  duplicate_in_file: "تکراری در فایل",
  already_member_or_invited: "عضو یا دعوت‌شده از قبل",
  plan_limit: "سقف اعضای پلن پر است",
};
const FILE_ERRORS: Record<string, string> = {
  empty_file: "فایل خالی است.",
  missing_email_column: "ستون email (یا «ایمیل») پیدا نشد.",
  too_many_rows: "حداکثر ۵۰۰ ردیف مجاز است.",
  file_too_large: "حجم فایل بیش از حد مجاز است.",
  invalid_xlsx: "فایل اکسل معتبر نیست (فقط .xlsx؛ فرمت قدیمی .xls پشتیبانی نمی‌شود).",
};
const ROLE_FA: Record<string, string> = { admin: "مدیر", manager: "سرپرست", hr: "منابع انسانی", employee: "کارمند" };
const SAMPLE = "﻿email,name,role\nali@example.com,علی رضایی,employee\nsara@example.com,سارا محمدی,manager\n";

export default function ImportPage({ params }: { params: Promise<{ slug: string }> }) {
  const slug = useSlug(params);
  const toast = useToast();
  const [drag, setDrag] = useState(false);
  const [text, setText] = useState("");
  const [xlsx, setXlsx] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [result, setResult] = useState<{ created: number; skipped: number; email_failed_lines: number[] } | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  const call = async (kind: "preview" | "commit") => {
    setBusy(true); setMessage(""); setResult(null);
    try {
      const response = await fetch(`/api/v1/companies/${encodeURIComponent(slug)}/members/import/${kind}`, {
        method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify(xlsx ? { xlsx_base64: xlsx } : { csv_text: text }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        setPreview(null);
        setMessage(response.status === 429 ? "تعداد ایمپورت‌ها در ساعت گذشته به سقف رسیده است." : FILE_ERRORS[String(data.detail)] ?? "عملیات ناموفق بود.");
        return;
      }
      if (kind === "preview") setPreview(data as Preview);
      else { setResult(data); setPreview(null); setText(""); setXlsx(""); toast("دعوت‌نامه‌ها ارسال شد"); }
    } catch { setMessage("اتصال برقرار نشد."); } finally { setBusy(false); }
  };

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setPreview(null); setResult(null); setMessage("");
    if (/\.xlsx$/i.test(file.name)) {
      if (file.size > 1_000_000) { setMessage(FILE_ERRORS.file_too_large); return; }
      const bytes = new Uint8Array(await file.arrayBuffer());
      let bin = ""; for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      setXlsx(btoa(bin)); setText(""); return;
    }
    if (file.size > 256_000) { setMessage(FILE_ERRORS.file_too_large); return; }
    setXlsx(""); setText(await file.text());
  };
  const downloadSample = () => {
    const url = URL.createObjectURL(new Blob([SAMPLE], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a"); a.href = url; a.download = "employees-sample.csv"; a.click(); URL.revokeObjectURL(url);
  };

  const step = result ? 3 : preview ? 2 : 1;
  const n = (v: number) => v.toLocaleString("fa-IR");
  return (
    <>
      <PageHeader title="ورود گروهی کارمندان" sub="فایل CSV یا Excel (.xlsx) با ستون‌های email، name و role" actions={<button type="button" className="btn ghost" onClick={downloadSample}><Icon name="download" size={16} /> دانلود نمونه</button>} />
      <div className="chips" aria-label="مراحل">{["۱. بارگذاری", "۲. پیش‌نمایش", "۳. ارسال"].map((l, i) => <span key={l} className={`chip${step === i + 1 ? " active" : ""}`}>{l}</span>)}</div>
      {!result && (
        <Card title="۱. بارگذاری فایل">
          <label className={`dropzone${drag ? " drag" : ""}`} style={{ display: "block", padding: 24, border: "2px dashed var(--border, #ccc)", borderRadius: 12, textAlign: "center", cursor: "pointer" }}
            onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)} onDrop={(e) => { e.preventDefault(); setDrag(false); onFile(e.dataTransfer.files?.[0]); }}>
            فایل را اینجا رها کنید یا برای انتخاب کلیک کنید
            <input type="file" accept=".csv,.xlsx,text/csv" hidden onChange={(e) => onFile(e.target.files?.[0])} />
          </label>
          {xlsx && <p className="muted">فایل Excel آماده‌ی پیش‌نمایش است.</p>}
          <label className="field"><span>یا محتوای CSV را بچسبانید</span>
            <textarea dir="ltr" rows={5} value={text} onChange={(e) => { setText(e.target.value); setXlsx(""); setPreview(null); }} placeholder="email,name,role" /></label>
          <div className={`form-msg${message ? " err" : ""}`} role="alert">{message}</div>
          <button type="button" className="btn primary" aria-busy={busy} disabled={busy || !slug || (!text.trim() && !xlsx)} onClick={() => call("preview")}>پیش‌نمایش</button>
        </Card>
      )}
      {preview && (
        <Card title="۲. پیش‌نمایش" flush>
          <p className="u-copy" aria-live="polite"><b>{n(preview.summary.valid)}</b> ردیف سالم · <b>{n(preview.summary.invalid)}</b> ردیف دارای خطا (از {n(preview.summary.total)})</p>
          <div className="table-wrap"><table><thead><tr><th>ردیف</th><th>ایمیل</th><th>نام</th><th>نقش</th><th>وضعیت</th></tr></thead>
            <tbody>{preview.rows.map((r) => <tr key={r.line}><td>{n(r.line)}</td><td dir="ltr">{r.email || "—"}</td><td>{r.name || "—"}</td><td>{ROLE_FA[r.role] ?? r.role}</td><td>{r.error ? <Badge tone="red">{ROW_ERRORS[r.error] ?? r.error}</Badge> : <Badge tone="green">آماده</Badge>}</td></tr>)}</tbody></table></div>
          <div className="header-actions">
            <button type="button" className="btn primary" aria-busy={busy} disabled={busy || preview.summary.valid === 0} onClick={() => call("commit")}>ارسال {n(preview.summary.valid)} دعوت‌نامه</button>
            <button type="button" className="btn ghost" onClick={() => setPreview(null)}>بازگشت</button>
          </div>
          {preview.summary.invalid > 0 && <p className="muted">ردیف‌های دارای خطا نادیده گرفته می‌شوند.</p>}
        </Card>
      )}
      {result && (
        <Card title="۳. انجام شد">
          <p role="status">{n(result.created)} دعوت‌نامه ارسال شد · {n(result.skipped)} ردیف رد شد.</p>
          {result.email_failed_lines.length > 0 && <p className="muted">ارسال ایمیل برای ردیف‌های {result.email_failed_lines.map(n).join("، ")} ناموفق بود؛ از صفحه‌ی «دعوت‌نامه‌ها» دوباره بفرستید.</p>}
          <button type="button" className="btn ghost" onClick={() => setResult(null)}>ورود گروهی جدید</button>
        </Card>
      )}
    </>
  );
}
