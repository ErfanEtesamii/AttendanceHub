"use client";

import { FormEvent, useEffect, useState } from "react";
import LocationPickerMap from "../../../../../components/location-picker-map";

type Policy = { mode: "ip" | "location"; allowed_cidr: string | null; latitude: string | null; longitude: string | null; radius_meters: number | null };
type Audit = { action: string; created_at: string };

export default function PolicyPage({ params }: { params: Promise<{ slug: string }> }) {
  const [slug, setSlug] = useState("");
  const [policy, setPolicy] = useState<Policy | null>(null);
  const [mode, setMode] = useState<"ip" | "location">("ip");
  const [cidr, setCidr] = useState("");
  const [latitude, setLatitude] = useState("");
  const [longitude, setLongitude] = useState("");
  const [radius, setRadius] = useState(100);
  const [message, setMessage] = useState("");
  const [testResult, setTestResult] = useState("");
  const [history, setHistory] = useState<Audit[]>([]);
  const base = `/api/v1/companies/${encodeURIComponent(slug)}`;

  useEffect(() => {
    params.then(({ slug: value }) => {
      setSlug(value);
      fetch(`/api/v1/companies/${encodeURIComponent(value)}/attendance-policy`).then((response) => response.ok ? response.json() : null).then((result: Policy | null) => {
        if (!result) return;
        setPolicy(result); setMode(result.mode); setCidr(result.allowed_cidr ?? "");
        setLatitude(result.latitude ?? ""); setLongitude(result.longitude ?? ""); setRadius(result.radius_meters ?? 100);
      });
      fetch(`/api/v1/companies/${encodeURIComponent(value)}/audit?action=attendance_policy.updated&limit=20`).then((response) => response.ok ? response.json() : []).then(setHistory);
    });
  }, [params]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const body = mode === "ip" ? { mode, allowed_cidr: cidr } : { mode, latitude: Number(latitude), longitude: Number(longitude), radius_meters: radius };
    const response = await fetch(`${base}/attendance-policy`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    setMessage(response.ok ? "سیاست حضور ذخیره شد. تغییرات روی ثبت‌های آینده اعمال می‌شود." : "سیاست نامعتبر است یا دسترسی تغییر ندارید.");
    if (response.ok) setHistory((current) => [{ action: "attendance_policy.updated", created_at: new Date().toISOString() }, ...current]);
  }

  async function testPolicy() {
    let body: Record<string, unknown> = {};
    if (mode === "location") {
      try {
        const position = await new Promise<GeolocationPosition>((resolve, reject) => navigator.geolocation.getCurrentPosition(resolve, reject, { enableHighAccuracy: true, timeout: 10000 }));
        body = { latitude: position.coords.latitude, longitude: position.coords.longitude, accuracy_meters: position.coords.accuracy, timestamp: new Date(position.timestamp).toISOString() };
      } catch { setTestResult("دریافت موقعیت ممکن نشد؛ دسترسی مرورگر را بررسی کنید."); return; }
    }
    const response = await fetch(`${base}/attendance-policy/test`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    if (!response.ok) { setTestResult("تست سیاست ناموفق بود."); return; }
    const result: { allowed: boolean; reason: string; distance_meters?: number | null } = await response.json();
    setTestResult(`${result.allowed ? "مجاز" : "غیرمجاز"} — ${result.reason}${result.distance_meters == null ? "" : `؛ فاصله ${Math.round(result.distance_meters)} متر`}`);
  }

  if (!policy) return <main className="p-8" aria-busy="true">در حال دریافت سیاست حضور…</main>;
  return <main className="mx-auto max-w-2xl space-y-6 p-8">
    <h1 className="text-2xl font-bold">سیاست حضور</h1>
    <form onSubmit={save} className="space-y-4 rounded border p-5">
      <label className="block">روش کنترل<select value={mode} onChange={(event) => setMode(event.target.value as "ip" | "location")} className="mt-2 block w-full rounded border p-2"><option value="ip">IP سازمان</option><option value="location">موقعیت جغرافیایی</option></select></label>
      {mode === "ip" ? <label className="block">CIDR یا IP مجاز<input dir="ltr" value={cidr} onChange={(event) => setCidr(event.target.value)} className="mt-2 w-full rounded border p-2" placeholder="192.168.10.0/24" /></label> : <>
        <div className="grid gap-3 sm:grid-cols-3"><label>عرض جغرافیایی<input dir="ltr" type="number" step="any" value={latitude} onChange={(event) => setLatitude(event.target.value)} className="mt-2 w-full rounded border p-2" /></label><label>طول جغرافیایی<input dir="ltr" type="number" step="any" value={longitude} onChange={(event) => setLongitude(event.target.value)} className="mt-2 w-full rounded border p-2" /></label><label>شعاع (متر)<input type="number" min="20" max="5000" value={radius} onChange={(event) => setRadius(Number(event.target.value))} className="mt-2 w-full rounded border p-2" /></label></div>
        <p className="text-sm">روی نقشه کلیک کنید تا مرکز محدوده انتخاب شود. موقعیت مرورگر قابل جعل است.</p>
        <LocationPickerMap latitude={latitude === "" ? null : Number(latitude)} longitude={longitude === "" ? null : Number(longitude)} radiusMeters={radius} onPick={(lat, lon) => { setLatitude(String(lat)); setLongitude(String(lon)); }} label="انتخاب مرکز محدودهٔ حضور" />
      </>}
      <button className="rounded bg-[var(--primary)] px-4 py-2 text-white">ذخیرهٔ سیاست</button>
    </form>
    <section className="rounded border p-5"><h2 className="font-semibold">تست سیاست فعلی</h2><p className="mt-2 text-sm">برای روش IP، نشانی اتصال فعلی بررسی می‌شود. برای لوکیشن، مرورگر موقعیت لحظه‌ای را می‌فرستد.</p><button type="button" onClick={testPolicy} className="mt-3 rounded border px-4 py-2">اجرای تست</button>{testResult && <p role="status" className="mt-3">{testResult}</p>}</section>
    <section className="rounded border p-5"><h2 className="font-semibold">آخرین تغییرات سیاست</h2>{history.length ? <ul className="mt-3 space-y-2">{history.map((entry, index) => <li key={`${entry.created_at}-${index}`}><time dateTime={entry.created_at}>{new Intl.DateTimeFormat("fa-IR-u-ca-persian", { dateStyle: "medium", timeStyle: "short" }).format(new Date(entry.created_at))}</time></li>)}</ul> : <p className="mt-2">تغییری ثبت نشده است.</p>}</section>
    {message && <p role="status">{message}</p>}
  </main>;
}
