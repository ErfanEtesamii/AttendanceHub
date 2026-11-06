"use client";

import Link from "next/link";
import { FormEvent, useEffect, useState } from "react";
import { useRouter } from "next/navigation";

type Member = { id: string; name: string; role: string; status: string };

export default function CompanySettingsPage({ params }: { params: Promise<{ slug: string }> }) {
  const [slug, setSlug] = useState("");
  const [members, setMembers] = useState<Member[]>([]);
  const [message, setMessage] = useState("");
  const [dangerStep, setDangerStep] = useState<"suspend" | "delete" | null>(null);
  const router = useRouter();
  useEffect(() => {
    params.then(({ slug: value }) => {
      setSlug(value);
      return fetch(`/api/v1/companies/${encodeURIComponent(value)}/members`);
    }).then((response) => response.ok ? response.json() : []).then(setMembers);
  }, [params]);
  const base = `/api/v1/companies/${encodeURIComponent(slug)}`;

  async function transfer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const response = await fetch(`${base}/transfer-ownership`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ target_member_id: form.get("target_member_id"), confirmation_slug: form.get("confirmation_slug"), current_password: form.get("current_password") }) });
    setMessage(response.ok ? "مالکیت منتقل شد. دسترسی شما اکنون نقش مدیر دارد." : "انتقال مالکیت ناموفق بود. رمز، شناسهٔ شرکت و عضو مقصد را بررسی کنید.");
  }

  async function danger(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!dangerStep) return;
    const form = new FormData(event.currentTarget);
    const endpoint = dangerStep === "suspend" ? `${base}/suspend` : base;
    const response = await fetch(endpoint, { method: dangerStep === "suspend" ? "POST" : "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ confirmation_slug: form.get("confirmation_slug"), current_password: form.get("current_password") }) });
    if (response.ok) router.replace("/dashboard");
    else setMessage("عملیات انجام نشد. رمز، شناسهٔ شرکت و مجوز خود را بررسی کنید.");
  }

  return <main className="mx-auto max-w-2xl space-y-7 p-8">
    <h1 className="text-2xl font-bold">تنظیمات شرکت</h1>
    <section className="rounded border p-5"><h2 className="font-semibold">زبان، تم و اعلان‌ها</h2><p className="mt-2">این گزینه‌ها در سطح حساب کاربری ذخیره می‌شوند.</p><Link href="/dashboard/settings" className="mt-3 inline-block text-blue-700 underline">تنظیمات حساب</Link></section>
    <form onSubmit={transfer} className="space-y-3 rounded border p-5"><h2 className="font-semibold">انتقال مالکیت</h2>
      <label className="block">عضو مقصد<select name="target_member_id" required className="mt-2 w-full rounded border p-2"><option value="">انتخاب عضو</option>{members.filter((member) => member.status === "active" && member.role !== "owner").map((member) => <option key={member.id} value={member.id}>{member.name} ({member.role})</option>)}</select></label>
      <label className="block">شناسهٔ شرکت را تایپ کنید: {slug}<input name="confirmation_slug" required autoComplete="off" className="mt-2 w-full rounded border p-2" /></label>
      <label className="block">رمز فعلی<input name="current_password" type="password" required autoComplete="current-password" className="mt-2 w-full rounded border p-2" /></label>
      <button className="rounded border px-4 py-2">انتقال مالکیت</button>
    </form>
    <section className="rounded border border-red-300 p-5"><h2 className="font-semibold">منطقهٔ حساس</h2><p className="mt-2 text-sm">تعلیق دسترسی اعضا را می‌بندد. حذف شرکت و داده‌های وابسته به آن دائمی است.</p>
      {!dangerStep ? <div className="mt-4 flex gap-3"><button type="button" onClick={() => setDangerStep("suspend")} className="rounded border px-4 py-2">تعلیق شرکت</button><button type="button" onClick={() => setDangerStep("delete")} className="rounded border border-red-600 px-4 py-2 text-red-700">حذف شرکت</button></div> : <form onSubmit={danger} className="mt-4 space-y-3"><p>مرحلهٔ دوم تأیید: {dangerStep === "delete" ? "حذف دائمی" : "تعلیق"} {slug}</p><label className="block">شناسهٔ شرکت<input name="confirmation_slug" required autoComplete="off" className="mt-2 w-full rounded border p-2" /></label><label className="block">رمز فعلی<input name="current_password" type="password" required autoComplete="current-password" className="mt-2 w-full rounded border p-2" /></label><button className="rounded border border-red-600 px-4 py-2 text-red-700">تأیید عملیات</button><button type="button" onClick={() => setDangerStep(null)} className="ms-3 rounded border px-4 py-2">انصراف</button></form>}
    </section>
    {message && <p role="status">{message}</p>}
  </main>;
}
