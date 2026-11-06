"use client";

import { FormEvent, useEffect, useState } from "react";
import Image from "next/image";
import QRCode from "qrcode";

type Company = { slug: string; name: string };

export default function ProfilePage() {
  const [name, setName] = useState("");
  const [message, setMessage] = useState("");
  const [companies, setCompanies] = useState<Company[]>([]);
  const [slug, setSlug] = useState("");
  const [link, setLink] = useState("");
  const [qr, setQr] = useState("");
  const [linkMessage, setLinkMessage] = useState("");

  useEffect(() => {
    fetch("/api/v1/auth/me").then((response) => response.ok ? response.json() : null).then((data) => { if (data) setName(data.name); });
    fetch("/api/v1/companies").then((response) => response.ok ? response.json() : []).then((data: Company[]) => {
      setCompanies(data);
      if (data.length > 0) setSlug(data[0].slug);
    });
  }, []);

  useEffect(() => {
    if (!link) return;
    let active = true;
    QRCode.toDataURL(link, { width: 220, margin: 2, errorCorrectionLevel: "M" }).then((value) => { if (active) setQr(value); }).catch(() => { if (active) setQr(""); });
    return () => { active = false; };
  }, [link]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const response = await fetch("/api/v1/auth/me", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name }) });
    setMessage(response.ok ? "پروفایل ذخیره شد." : "ذخیرهٔ پروفایل ناموفق بود.");
  }

  async function createLink() {
    setLink("");
    setQr("");
    const response = await fetch(`/api/v1/telegram/join-link/${encodeURIComponent(slug)}`, { method: "POST" });
    if (!response.ok) { setLinkMessage("بات تلگرام برای این شرکت آماده نیست یا دسترسی شما تغییر کرده است."); return; }
    const data: { url: string } = await response.json();
    setLink(data.url);
    setLinkMessage("این لینک یک‌بارمصرف است و پس از ۱۵ دقیقه منقضی می‌شود. آن را فقط در حساب تلگرام خود باز کنید.");
  }

  async function revokeLink() {
    await fetch(`/api/v1/telegram/join-link/${encodeURIComponent(slug)}`, { method: "DELETE" });
    setLink("");
    setQr("");
    setLinkMessage("لینک اتصال باطل شد.");
  }

  return <main className="mx-auto max-w-xl p-8">
    <h1 className="text-2xl font-bold">پروفایل</h1>
    <form onSubmit={save} className="mt-6 rounded border p-5">
      <label className="block">نام<input value={name} onChange={(event) => setName(event.target.value)} required className="mt-2 w-full rounded border p-2" /></label>
      <button className="mt-4 rounded bg-[var(--primary)] px-4 py-2 text-white">ذخیره</button>
    </form>
    {message && <p className="mt-4" aria-live="polite">{message}</p>}
    <section className="mt-8 rounded border p-5" aria-labelledby="telegram-title">
      <h2 id="telegram-title" className="text-lg font-semibold">اتصال حساب تلگرام</h2>
      <p className="mt-2 text-sm">شرکت خود را انتخاب کنید و لینک اتصال را در تلگرام باز کنید.</p>
      {companies.length === 0 ? <p className="mt-3">ابتدا عضو یک شرکت شوید.</p> : <>
        <label className="mt-4 block">شرکت<select value={slug} onChange={(event) => { setSlug(event.target.value); setLink(""); setQr(""); setLinkMessage(""); }} className="mt-2 w-full rounded border p-2">{companies.map((company) => <option key={company.slug} value={company.slug}>{company.name}</option>)}</select></label>
        <div className="mt-4 flex flex-wrap gap-3">
          <button type="button" onClick={createLink} className="rounded bg-[var(--primary)] px-4 py-2 text-white">ساخت لینک اتصال</button>
          {link && <button type="button" onClick={revokeLink} className="rounded border px-4 py-2">ابطال لینک</button>}
        </div>
        {link && <a href={link} target="_blank" rel="noopener noreferrer" dir="ltr" className="mt-4 block break-all text-blue-700 underline">باز کردن لینک در تلگرام</a>}
        {qr && <Image src={qr} width={220} height={220} alt="کد QR لینک اتصال تلگرام" unoptimized className="mt-4 rounded border bg-white p-2" />}
      </>}
      {linkMessage && <p className="mt-3 text-sm" aria-live="polite">{linkMessage}</p>}
    </section>
  </main>;
}
