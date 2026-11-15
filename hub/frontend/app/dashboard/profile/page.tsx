"use client";

import { FormEvent, useEffect, useState } from "react";
import Image from "next/image";
import QRCode from "qrcode";
import { Card, EmptyState, PageHeader } from "@/components/ui/kit";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/api";

type Company = { slug: string; name: string };

export default function ProfilePage() {
  const toast = useToast();
  const [name, setName] = useState("");
  const [companies, setCompanies] = useState<Company[]>([]);
  const [slug, setSlug] = useState("");
  const [link, setLink] = useState("");
  const [qr, setQr] = useState("");
  const [linkMsg, setLinkMsg] = useState("");

  useEffect(() => {
    api<{ name: string }>("/auth/me").then((d) => setName(d.name)).catch(() => {});
    api<Company[]>("/companies").then((d) => { setCompanies(d); if (d.length) setSlug(d[0].slug); }).catch(() => {});
  }, []);
  useEffect(() => {
    if (!link) return;
    let on = true;
    QRCode.toDataURL(link, { width: 220, margin: 2, errorCorrectionLevel: "M" }).then((v) => { if (on) setQr(v); }).catch(() => { if (on) setQr(""); });
    return () => { on = false; };
  }, [link]);

  async function save(e: FormEvent) {
    e.preventDefault();
    try { await api("/auth/me", { method: "PATCH", json: { name } }); toast("پروفایل ذخیره شد."); } catch (x) { toast((x as Error).message, true); }
  }
  async function createLink() {
    setLink(""); setQr("");
    try {
      const d = await api<{ url: string }>(`/telegram/join-link/${encodeURIComponent(slug)}`, { method: "POST" });
      setLink(d.url); setLinkMsg("این لینک یک‌بارمصرف است و پس از ۱۵ دقیقه منقضی می‌شود. آن را فقط در حساب تلگرام خود باز کنید.");
    } catch { setLinkMsg("بات تلگرام برای این شرکت آماده نیست یا دسترسی شما تغییر کرده است."); }
  }
  async function revokeLink() {
    await api(`/telegram/join-link/${encodeURIComponent(slug)}`, { method: "DELETE" }).catch(() => {});
    setLink(""); setQr(""); setLinkMsg("لینک اتصال باطل شد.");
  }

  return (
    <>
      <PageHeader title="پروفایل" sub="نام نمایشی و اتصال حساب تلگرام" />
      <Card title="اطلاعات شخصی">
        <form className="form" onSubmit={save}>
          <label className="field"><span>نام</span><input value={name} onChange={(e) => setName(e.target.value)} required /></label>
          <div className="modal-actions"><button className="btn primary" type="submit">ذخیره</button></div>
        </form>
      </Card>
      <Card title="اتصال حساب تلگرام">
        {companies.length === 0 ? <EmptyState icon="user" message="ابتدا عضو یک شرکت شوید" /> : (
          <div className="form">
            <p className="muted u-copy">شرکت را انتخاب کنید و لینک اتصال را در تلگرام باز کنید.</p>
            <label className="field"><span>شرکت</span><select value={slug} onChange={(e) => { setSlug(e.target.value); setLink(""); setQr(""); setLinkMsg(""); }}>{companies.map((c) => <option key={c.slug} value={c.slug}>{c.name}</option>)}</select></label>
            <div className="header-actions">
              <button type="button" className="btn primary" onClick={createLink}>ساخت لینک اتصال</button>
              {link && <button type="button" className="btn ghost" onClick={revokeLink}>ابطال لینک</button>}
            </div>
            {link && <a href={link} target="_blank" rel="noopener noreferrer" dir="ltr" className="btn ghost">باز کردن در تلگرام</a>}
            {qr && <Image src={qr} width={220} height={220} alt="کد QR لینک اتصال تلگرام" unoptimized style={{ background: "#fff", padding: 8, borderRadius: 12 }} />}
            <div className="muted" aria-live="polite">{linkMsg}</div>
          </div>
        )}
      </Card>
    </>
  );
}
