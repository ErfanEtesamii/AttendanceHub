"use client";

import { FormEvent, useEffect, useState } from "react";
import Image from "next/image";

type Company = { name: string; name_en: string | null; industry: string | null; city: string | null; phone: string | null; logo_url: string | null };
type Calendar = { weekend_days: number[]; half_day_weekdays: number[]; work_start: string; work_end: string; late_grace_minutes: number };
type Holiday = { id: string; date: string; title: string };
const days = ["دوشنبه", "سه‌شنبه", "چهارشنبه", "پنجشنبه", "جمعه", "شنبه", "یکشنبه"];

export default function CompanyPage({ params }: { params: Promise<{ slug: string }> }) {
  const [slug, setSlug] = useState("");
  const [company, setCompany] = useState<Company | null>(null);
  const [calendar, setCalendar] = useState<Calendar | null>(null);
  const [holidays, setHolidays] = useState<Holiday[]>([]);
  const [message, setMessage] = useState("");

  useEffect(() => {
    params.then(({ slug: value }) => {
      setSlug(value);
      const base = `/api/v1/companies/${encodeURIComponent(value)}`;
      fetch(base).then((response) => response.ok ? response.json() : null).then(setCompany);
      fetch(`${base}/work-calendar`).then((response) => response.ok ? response.json() : null).then(setCalendar);
      fetch(`${base}/holidays`).then((response) => response.ok ? response.json() : []).then(setHolidays);
    });
  }, [params]);

  const base = `/api/v1/companies/${encodeURIComponent(slug)}`;
  async function saveCompany(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const response = await fetch(base, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(Object.fromEntries(form)) });
    setMessage(response.ok ? "اطلاعات شرکت ذخیره شد." : "ذخیرهٔ اطلاعات شرکت ناموفق بود.");
  }
  async function uploadLogo(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const input = event.currentTarget.elements.namedItem("logo") as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    if (file.size > 2_097_152 || !["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
      setMessage("لوگو باید PNG، JPEG یا WebP و حداکثر ۲ مگابایت باشد.");
      return;
    }
    const response = await fetch(`${base}/logo`, { method: "POST", headers: { "Content-Type": file.type }, body: file });
    if (response.ok) setCompany((current) => current ? { ...current, logo_url: `${base}/logo?v=${Date.now()}` } : current);
    setMessage(response.ok ? "لوگو ذخیره شد." : "آپلود لوگو ناموفق بود. نوع و اندازهٔ فایل را بررسی کنید.");
  }
  async function saveCalendar(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const response = await fetch(`${base}/work-calendar`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({
      weekend_days: form.getAll("weekend_days").map(Number), half_day_weekdays: form.getAll("half_day_weekdays").map(Number),
      work_start: form.get("work_start"), work_end: form.get("work_end"), late_grace_minutes: Number(form.get("late_grace_minutes")),
    }) });
    setMessage(response.ok ? "تقویم کاری ذخیره شد." : "روزهای تعطیل و نیمه‌کاری نباید هم‌پوشانی داشته باشند؛ ساعت‌ها را هم بررسی کنید.");
  }
  async function addHoliday(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const response = await fetch(`${base}/holidays`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(Object.fromEntries(form)) });
    setMessage(response.ok ? "تعطیلی اضافه شد." : "ثبت تعطیلی ناموفق بود یا این تاریخ قبلاً ثبت شده است.");
    if (response.ok) {
      const holiday: Holiday = await response.json();
      setHolidays((current) => [...current, holiday].sort((a, b) => a.date.localeCompare(b.date)));
      formElement.reset();
    }
  }
  async function removeHoliday(id: string) {
    const response = await fetch(`${base}/holidays/${encodeURIComponent(id)}`, { method: "DELETE" });
    if (response.ok) setHolidays((current) => current.filter((holiday) => holiday.id !== id));
    else setMessage("حذف تعطیلی ناموفق بود.");
  }

  if (!company) return <main className="p-8" aria-busy="true">در حال دریافت اطلاعات شرکت…</main>;
  return <main className="mx-auto max-w-3xl space-y-8 p-8">
    <h1 className="text-2xl font-bold">اطلاعات شرکت</h1>
    <form onSubmit={saveCompany} className="space-y-4 rounded border p-5">
      <h2 className="text-lg font-semibold">پروفایل شرکت</h2>
      {([ ["name", "نام فارسی", company.name], ["name_en", "نام انگلیسی", company.name_en], ["industry", "صنعت", company.industry], ["city", "شهر", company.city], ["phone", "تلفن", company.phone] ] as const).map(([key, title, value]) => <label key={key} className="block">{title}<input name={key} defaultValue={value ?? ""} required={key === "name"} className="mt-2 w-full rounded border p-2" /></label>)}
      <button className="rounded bg-[var(--primary)] px-4 py-2 text-white">ذخیرهٔ پروفایل</button>
    </form>
    <form onSubmit={uploadLogo} className="space-y-3 rounded border p-5"><h2 className="text-lg font-semibold">لوگوی شرکت</h2>
      {company.logo_url && <Image src={company.logo_url} alt={`لوگوی ${company.name}`} width={96} height={96} unoptimized className="h-24 w-24 rounded border object-contain" />}
      <label className="block">فایل PNG، JPEG یا WebP<input type="file" name="logo" accept="image/png,image/jpeg,image/webp" required className="mt-2 block w-full" /></label>
      <button className="rounded border px-4 py-2">آپلود لوگو</button>
    </form>
    {calendar && <form onSubmit={saveCalendar} className="space-y-4 rounded border p-5">
      <h2 className="text-lg font-semibold">تقویم کاری</h2>
      <p className="text-sm">روزهای هفته بر پایهٔ دوشنبه تا یکشنبه نمایش داده شده‌اند.</p>
      <div className="grid gap-4 sm:grid-cols-2">
        <fieldset><legend>روزهای تعطیل</legend>{days.map((day, index) => <label key={day} className="block"><input type="checkbox" name="weekend_days" value={index} defaultChecked={calendar.weekend_days.includes(index)} /> {day}</label>)}</fieldset>
        <fieldset><legend>روزهای نیمه‌کاری</legend>{days.map((day, index) => <label key={day} className="block"><input type="checkbox" name="half_day_weekdays" value={index} defaultChecked={calendar.half_day_weekdays.includes(index)} /> {day}</label>)}</fieldset>
      </div>
      <div className="grid gap-3 sm:grid-cols-3"><label>شروع کار<input type="time" name="work_start" defaultValue={calendar.work_start} required className="mt-2 w-full rounded border p-2" /></label><label>پایان کار<input type="time" name="work_end" defaultValue={calendar.work_end} required className="mt-2 w-full rounded border p-2" /></label><label>مهلت تأخیر (دقیقه)<input type="number" name="late_grace_minutes" min="0" max="180" defaultValue={calendar.late_grace_minutes} required className="mt-2 w-full rounded border p-2" /></label></div>
      <button className="rounded bg-[var(--primary)] px-4 py-2 text-white">ذخیرهٔ تقویم</button>
    </form>}
    <section className="space-y-4 rounded border p-5"><h2 className="text-lg font-semibold">تعطیلات رسمی و داخلی</h2>
      <form onSubmit={addHoliday} className="flex flex-wrap gap-3"><label>تاریخ میلادی<input type="date" name="date" required className="mt-2 block rounded border p-2" /></label><label>عنوان<input name="title" required maxLength={160} className="mt-2 block rounded border p-2" /></label><button className="self-end rounded bg-[var(--primary)] px-4 py-2 text-white">افزودن</button></form>
      {holidays.length === 0 ? <p>تعطیلی ثبت نشده است.</p> : <ul className="space-y-2">{holidays.map((holiday) => <li key={holiday.id} className="flex items-center justify-between gap-3 border-t pt-2"><span>{holiday.title} — <time dateTime={holiday.date}>{holiday.date}</time></span><button type="button" onClick={() => removeHoliday(holiday.id)} className="text-red-700 underline">حذف</button></li>)}</ul>}
    </section>
    {message && <p role="status">{message}</p>}
  </main>;
}
