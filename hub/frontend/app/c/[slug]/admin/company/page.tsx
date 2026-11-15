"use client";

import Image from "next/image";
import { FormEvent, useCallback, useEffect, useState } from "react";
import { Badge, Card, EmptyState, ErrorState, PageHeader, Skeleton } from "@/components/ui/kit";
import { ConfirmDialog } from "@/components/ui/modal";
import { Tabs } from "@/components/ui/tabs";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/api";
import { useSlug } from "@/lib/use-slug";

type Company = { name: string; name_en: string | null; industry: string | null; city: string | null; phone: string | null; logo_url: string | null };
type Calendar = { weekend_days: number[]; half_day_weekdays: number[]; work_start: string; work_end: string; late_grace_minutes: number };
type Holiday = { id: string; date: string; title: string };
type Tab = "profile" | "hours" | "holidays";
const DAYS = ["دوشنبه", "سه‌شنبه", "چهارشنبه", "پنجشنبه", "جمعه", "شنبه", "یکشنبه"];
const faDate = (iso: string) => new Intl.DateTimeFormat("fa-IR-u-ca-persian", { dateStyle: "full" }).format(new Date(`${iso}T12:00:00`));

export default function CompanyPage({ params }: { params: Promise<{ slug: string }> }) {
  const slug = useSlug(params);
  const toast = useToast();
  const base = `/companies/${encodeURIComponent(slug)}`;
  const [tab, setTab] = useState<Tab>("profile");
  const [company, setCompany] = useState<Company | null>(null);
  const [calendar, setCalendar] = useState<Calendar | null>(null);
  const [holidays, setHolidays] = useState<Holiday[]>([]);
  const [failed, setFailed] = useState(false);
  const [weekend, setWeekend] = useState<number[]>([]);
  const [half, setHalf] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  const [delHoliday, setDelHoliday] = useState<Holiday | null>(null);

  const load = useCallback(() => {
    setFailed(false);
    api<Company>(base).then(setCompany).catch(() => setFailed(true));
    api<Calendar>(`${base}/work-calendar`).then((c) => { setCalendar(c); setWeekend(c.weekend_days); setHalf(c.half_day_weekdays); }).catch(() => undefined);
    api<Holiday[]>(`${base}/holidays`).then(setHolidays).catch(() => undefined);
  }, [base]);
  useEffect(load, [load]);

  async function run(fn: () => Promise<unknown>, ok: string) { setBusy(true); try { await fn(); toast(ok); } catch (e) { toast((e as Error).message, true); } setBusy(false); }

  const saveCompany = (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); const f = Object.fromEntries(new FormData(e.currentTarget)); run(() => api(base, { method: "PATCH", json: f }), "اطلاعات شرکت ذخیره شد."); };
  const uploadLogo = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > 2_097_152 || !["image/png", "image/jpeg", "image/webp"].includes(file.type)) { toast("لوگو باید PNG، JPEG یا WebP و حداکثر ۲ مگابایت باشد.", true); return; }
    await run(async () => { await api(`${base}/logo`, { method: "POST", headers: { "Content-Type": file.type }, body: file }); setCompany((c) => (c ? { ...c, logo_url: `/api/v1${base}/logo?v=${Date.now()}` } : c)); }, "لوگو ذخیره شد.");
  };
  const saveCalendar = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); const f = new FormData(e.currentTarget);
    if (weekend.some((d) => half.includes(d))) { toast("یک روز نمی‌تواند هم تعطیل باشد هم نیمه‌کاری.", true); return; }
    if (String(f.get("work_end")) <= String(f.get("work_start"))) { toast("پایان کار باید بعد از شروع کار باشد.", true); return; }
    run(() => api(`${base}/work-calendar`, { method: "PUT", json: { weekend_days: weekend, half_day_weekdays: half, work_start: f.get("work_start"), work_end: f.get("work_end"), late_grace_minutes: Number(f.get("late_grace_minutes")) } }), "ساعت و تقویم کاری ذخیره شد.");
  };
  const addHoliday = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); const form = e.currentTarget; const f = Object.fromEntries(new FormData(form));
    setBusy(true);
    try { const h = await api<Holiday>(`${base}/holidays`, { method: "POST", json: f }); setHolidays((c) => [...c, h].sort((a, b) => a.date.localeCompare(b.date))); form.reset(); toast("تعطیلی اضافه شد."); }
    catch (err) { toast((err as Error).message, true); }
    setBusy(false);
  };
  const toggle = (list: number[], set: (v: number[]) => void, i: number) => set(list.includes(i) ? list.filter((x) => x !== i) : [...list, i]);

  if (failed) return <><PageHeader title="اطلاعات شرکت" /><ErrorState message="دریافت اطلاعات شرکت ناموفق بود." onRetry={load} /></>;
  if (!company) return <><PageHeader title="اطلاعات شرکت" /><Skeleton kind="settings" /></>;
  return (
    <>
      <PageHeader title="اطلاعات شرکت" sub="پروفایل، ساعت کاری و تعطیلات" />
      <Tabs label="بخش‌های اطلاعات شرکت" value={tab} onChange={setTab} items={[["profile", "پروفایل"], ["hours", "ساعت و روزهای کاری"], ["holidays", `تعطیلات (${holidays.length.toLocaleString("fa-IR")})`]]} />

      {tab === "profile" && (
        <div className="grid-2">
          <Card title="پروفایل شرکت">
            <form className="form" onSubmit={saveCompany}>
              {([["name", "نام فارسی", company.name], ["name_en", "نام انگلیسی", company.name_en], ["industry", "حوزه‌ی فعالیت", company.industry], ["city", "شهر", company.city], ["phone", "تلفن", company.phone]] as const).map(([k, l, v]) => (
                <label key={k} className="field"><span>{l}</span><input name={k} defaultValue={v ?? ""} required={k === "name"} dir={k === "name_en" || k === "phone" ? "ltr" : undefined} /></label>
              ))}
              <div className="modal-actions"><button className="btn primary" type="submit" disabled={busy} aria-busy={busy}>ذخیره‌ی پروفایل</button></div>
            </form>
          </Card>
          <Card title="لوگوی شرکت">
            <div className="stack">
              {company.logo_url ? <Image src={company.logo_url} alt={`لوگوی ${company.name}`} width={96} height={96} unoptimized style={{ borderRadius: 16, objectFit: "contain", background: "var(--card-2)" }} /> : <div className="muted">لوگویی بارگذاری نشده است.</div>}
              <label className="btn ghost" style={{ cursor: "pointer" }}>انتخاب فایل لوگو<input type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => uploadLogo(e.target.files?.[0])} /></label>
              <p className="muted u-copy">PNG، JPEG یا WebP؛ حداکثر ۲ مگابایت.</p>
            </div>
          </Card>
        </div>
      )}

      {tab === "hours" && (calendar ? (
        <form className="form" onSubmit={saveCalendar}>
          <div className="grid-2">
            <Card title="روزهای تعطیل"><div className="chips" role="group" aria-label="روزهای تعطیل">{DAYS.map((d, i) => <button key={d} type="button" aria-pressed={weekend.includes(i)} className={`chip${weekend.includes(i) ? " active" : ""}`} onClick={() => toggle(weekend, setWeekend, i)}>{d}</button>)}</div></Card>
            <Card title="روزهای نیمه‌کاری"><div className="chips" role="group" aria-label="روزهای نیمه‌کاری">{DAYS.map((d, i) => <button key={d} type="button" aria-pressed={half.includes(i)} className={`chip${half.includes(i) ? " active" : ""}`} disabled={weekend.includes(i)} onClick={() => toggle(half, setHalf, i)}>{d}</button>)}</div></Card>
          </div>
          <Card title="ساعت کاری">
            <div className="form-grid">
              <label className="field"><span>شروع کار</span><input type="time" name="work_start" dir="ltr" defaultValue={calendar.work_start} required /></label>
              <label className="field"><span>پایان کار</span><input type="time" name="work_end" dir="ltr" defaultValue={calendar.work_end} required /></label>
              <label className="field"><span>مهلت تأخیر (دقیقه)</span><input type="number" name="late_grace_minutes" dir="ltr" min={0} max={180} defaultValue={calendar.late_grace_minutes} required /></label>
            </div>
          </Card>
          <div className="modal-actions"><button className="btn primary" type="submit" disabled={busy} aria-busy={busy}>ذخیره‌ی ساعت و تقویم</button></div>
        </form>
      ) : <Skeleton kind="settings" />)}

      {tab === "holidays" && (
        <>
          <Card title="افزودن تعطیلی">
            <form className="filters" onSubmit={addHoliday}>
              <label className="field"><span>تاریخ (میلادی)</span><input type="date" name="date" dir="ltr" required /></label>
              <label className="field grow"><span>عنوان</span><input name="title" required maxLength={160} placeholder="مثلاً عید فطر" /></label>
              <button className="btn primary" type="submit" disabled={busy}>افزودن</button>
            </form>
          </Card>
          {holidays.length === 0 ? <EmptyState icon="calendar" message="تعطیلی‌ای ثبت نشده است" hint="تعطیلات رسمی و داخلی شرکت را اینجا اضافه کنید." /> : (
            <div className="card flush"><div className="table-wrap"><table><thead><tr><th>تاریخ</th><th>عنوان</th><th /></tr></thead>
              <tbody>{holidays.map((h) => <tr key={h.id}><td>{faDate(h.date)} <Badge>{h.date}</Badge></td><td>{h.title}</td><td><div className="row-actions"><button type="button" className="btn danger small" onClick={() => setDelHoliday(h)}>حذف</button></div></td></tr>)}</tbody></table></div></div>
          )}
        </>
      )}
      {delHoliday && <ConfirmDialog title="حذف تعطیلی" danger confirmText="حذف" message={`تعطیلی «${delHoliday.title}» حذف شود؟`} onClose={() => setDelHoliday(null)}
        onConfirm={async () => { try { await api(`${base}/holidays/${encodeURIComponent(delHoliday.id)}`, { method: "DELETE" }); setHolidays((c) => c.filter((h) => h.id !== delHoliday.id)); toast("تعطیلی حذف شد."); } catch (e) { toast((e as Error).message, true); } setDelHoliday(null); }} />}
    </>
  );
}
