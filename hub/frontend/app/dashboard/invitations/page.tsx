"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { Card, PageHeader } from "@/components/ui/kit";
import { api } from "@/lib/api";

function Accept() {
  const params = useSearchParams();
  const router = useRouter();
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  async function accept() {
    const token = params.get("token");
    if (!token) return setMsg("لینک دعوت معتبر نیست.");
    setBusy(true); setMsg("");
    try { const b = await api<{ slug: string }>("/companies/invitations/accept", { method: "POST", json: { token } }); router.replace(`/invite?done=${encodeURIComponent(b.slug)}`); }
    catch { setMsg("دعوت‌نامه معتبر نیست، منقضی شده یا با ایمیل حساب شما سازگار نیست."); setBusy(false); }
  }
  return (
    <>
      <PageHeader title="دعوت به شرکت" sub="پس از پذیرش، نقش تعیین‌شده برای شما فعال می‌شود" />
      <Card>
        <div className={`form-msg${msg ? " err" : ""}`} role="alert">{msg}</div>
        <button type="button" className="btn primary" onClick={accept} disabled={busy} aria-busy={busy}>پذیرش دعوت</button>
      </Card>
    </>
  );
}
export default function InvitationsPage() { return <Suspense><Accept /></Suspense>; }
