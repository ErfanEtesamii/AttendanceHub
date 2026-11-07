"use client";

import { FormEvent, useEffect, useState } from "react";
import LocationPickerMap from "../../../../../components/location-picker-map";

type IpRange = { cidr: string; label: string };
type Geofence = { name: string; latitude: string; longitude: string; radius_meters: number };
type Policy = { mode: "ip" | "location"; allowed_cidr: string | null; latitude: string | null; longitude: string | null; radius_meters: number | null; ip_ranges: IpRange[]; geofences: Geofence[] };
type Audit = { action: string; created_at: string };

export default function PolicyPage({ params }: { params: Promise<{ slug: string }> }) {
  const [slug, setSlug] = useState("");
  const [policy, setPolicy] = useState<Policy | null>(null);
  const [mode, setMode] = useState<"ip" | "location">("ip");
  const [cidr, setCidr] = useState("");
  const [latitude, setLatitude] = useState("");
  const [longitude, setLongitude] = useState("");
  const [radius, setRadius] = useState(100);
  const [extraRanges, setExtraRanges] = useState<IpRange[]>([]);
  const [extraGeofences, setExtraGeofences] = useState<Geofence[]>([]);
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
        setExtraRanges((result.ip_ranges ?? []).slice(1).map((item) => ({ cidr: item.cidr, label: item.label ?? "" })));
        setExtraGeofences((result.geofences ?? []).slice(1).map((item) => ({ name: item.name, latitude: String(item.latitude), longitude: String(item.longitude), radius_meters: item.radius_meters })));
      });
      fetch(`/api/v1/companies/${encodeURIComponent(value)}/audit?action=attendance_policy.updated&limit=20`).then((response) => response.ok ? response.json() : []).then(setHistory);
    });
  }, [params]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const body = mode === "ip"
      ? { mode, ip_ranges: [{ cidr, label: "Primary network" }, ...extraRanges] }
      : { mode, geofences: [{ name: "Primary location", latitude: Number(latitude), longitude: Number(longitude), radius_meters: radius }, ...extraGeofences.map((fence) => ({ ...fence, latitude: Number(fence.latitude), longitude: Number(fence.longitude) }))] };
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
      {mode === "ip" ? <div className="space-y-3">
        {extraRanges.map((range, index) => <div key={index} className="grid gap-2 rounded border p-3 sm:grid-cols-[1fr_1fr_auto]">
          <label>برچسب<input value={range.label} onChange={(event) => setExtraRanges((current) => current.map((item, position) => position === index ? { ...item, label: event.target.value } : item))} className="mt-1 w-full rounded border p-2" /></label>
          <label>IP یا CIDR<input dir="ltr" value={range.cidr} onChange={(event) => setExtraRanges((current) => current.map((item, position) => position === index ? { ...item, cidr: event.target.value } : item))} className="mt-1 w-full rounded border p-2" /></label>
          <button type="button" onClick={() => setExtraRanges((current) => current.filter((_, position) => position !== index))} className="rounded border px-3">حذف</button>
        </div>)}
        <button type="button" disabled={extraRanges.length >= 9} onClick={() => setExtraRanges((current) => [...current, { cidr: "", label: "" }])} className="rounded border px-3 py-2">افزودن رنج IP</button>
      </div> : <div className="space-y-3">
        {extraGeofences.map((fence, index) => <div key={index} className="grid gap-2 rounded border p-3 sm:grid-cols-2">
          <label>نام شعبه<input value={fence.name} onChange={(event) => setExtraGeofences((current) => current.map((item, position) => position === index ? { ...item, name: event.target.value } : item))} className="mt-1 w-full rounded border p-2" /></label>
          <label>شعاع (متر)<input type="number" min="20" max="5000" value={fence.radius_meters} onChange={(event) => setExtraGeofences((current) => current.map((item, position) => position === index ? { ...item, radius_meters: Number(event.target.value) } : item))} className="mt-1 w-full rounded border p-2" /></label>
          <label>عرض جغرافیایی<input dir="ltr" type="number" step="any" value={fence.latitude} onChange={(event) => setExtraGeofences((current) => current.map((item, position) => position === index ? { ...item, latitude: event.target.value } : item))} className="mt-1 w-full rounded border p-2" /></label>
          <label>طول جغرافیایی<input dir="ltr" type="number" step="any" value={fence.longitude} onChange={(event) => setExtraGeofences((current) => current.map((item, position) => position === index ? { ...item, longitude: event.target.value } : item))} className="mt-1 w-full rounded border p-2" /></label>
          <button type="button" onClick={() => setExtraGeofences((current) => current.filter((_, position) => position !== index))} className="rounded border px-3 py-2">حذف شعبه</button>
        </div>)}
        <button type="button" disabled={extraGeofences.length >= 9} onClick={() => setExtraGeofences((current) => [...current, { name: "", latitude: "", longitude: "", radius_meters: 100 }])} className="rounded border px-3 py-2">افزودن شعبه</button>
      </div>}
      <button className="rounded bg-[var(--primary)] px-4 py-2 text-white">ذخیرهٔ سیاست</button>
    </form>
    <section className="rounded border p-5"><h2 className="font-semibold">تست سیاست فعلی</h2><p className="mt-2 text-sm">برای روش IP، نشانی اتصال فعلی بررسی می‌شود. برای لوکیشن، مرورگر موقعیت لحظه‌ای را می‌فرستد.</p><button type="button" onClick={testPolicy} className="mt-3 rounded border px-4 py-2">اجرای تست</button>{testResult && <p role="status" className="mt-3">{testResult}</p>}</section>
    <section className="rounded border p-5"><h2 className="font-semibold">آخرین تغییرات سیاست</h2>{history.length ? <ul className="mt-3 space-y-2">{history.map((entry, index) => <li key={`${entry.created_at}-${index}`}><time dateTime={entry.created_at}>{new Intl.DateTimeFormat("fa-IR-u-ca-persian", { dateStyle: "medium", timeStyle: "short" }).format(new Date(entry.created_at))}</time></li>)}</ul> : <p className="mt-2">تغییری ثبت نشده است.</p>}</section>
    {message && <p role="status">{message}</p>}
  </main>;
}
