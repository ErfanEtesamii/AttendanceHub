"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { z } from "zod";
import LocationPickerMap from "../../../../components/location-picker-map";

import fa from "../../../../messages/fa.json";
import en from "../../../../messages/en.json";

type Mode = "ip" | "location";
type BotMode = "shared" | "dedicated";
type WizardData = {
  name: string;
  name_en: string;
  slug: string;
  industry: string;
  employee_count_range: string;
  city: string;
  phone: string;
  registration_id: string;
  timezone: string;
  weekend_days: number[];
  half_day_weekdays: number[];
  work_start: string;
  work_end: string;
  late_grace_minutes: number;
  mode: Mode;
  allowed_cidr: string;
  extra_ip_ranges: { cidr: string; label: string }[];
  extra_geofences: { name: string; latitude: string; longitude: string; radius_meters: number }[];
  latitude: string;
  longitude: string;
  radius_meters: number;
  bot_mode: BotMode;
  dedicated_token: string;
  terms_accepted: boolean;
};

const initialData: WizardData = {
  name: "", name_en: "", slug: "", industry: "", employee_count_range: "", city: "",
  phone: "", registration_id: "", timezone: "Asia/Tehran", weekend_days: [4],
  half_day_weekdays: [3], work_start: "09:00", work_end: "17:00", late_grace_minutes: 15,
  mode: "ip", allowed_cidr: "", extra_ip_ranges: [], extra_geofences: [], latitude: "", longitude: "", radius_meters: 100,
  bot_mode: "shared", dedicated_token: "", terms_accepted: false,
};

const companySchema = z.object({
  name: z.string().trim().min(2).max(160),
  slug: z.string().regex(/^[a-z0-9](?:[a-z0-9-]{1,62}[a-z0-9])?$/).refine((value) => !value.includes("--")),
  timezone: z.string().min(1).max(64),
  weekend_days: z.array(z.number().int().min(0).max(6)),
  half_day_weekdays: z.array(z.number().int().min(0).max(6)),
  work_start: z.string().regex(/^\d{2}:\d{2}$/),
  work_end: z.string().regex(/^\d{2}:\d{2}$/),
  late_grace_minutes: z.number().int().min(0).max(180),
  mode: z.enum(["ip", "location"]),
  allowed_cidr: z.string(),
  extra_ip_ranges: z.array(z.object({ cidr: z.string().min(1).max(64), label: z.string().max(100) })).max(9),
  extra_geofences: z.array(z.object({ name: z.string().min(1).max(100), latitude: z.string(), longitude: z.string(), radius_meters: z.number().int().min(20).max(5000) })).max(9),
  latitude: z.string(),
  longitude: z.string(),
  radius_meters: z.number().int().min(20).max(5000),
  bot_mode: z.enum(["shared", "dedicated"]),
  dedicated_token: z.string(),
}).superRefine((value, context) => {
  if (value.work_end <= value.work_start) context.addIssue({ code: "custom", message: "work_hours" });
  if (value.weekend_days.some((day) => value.half_day_weekdays.includes(day))) context.addIssue({ code: "custom", message: "work_days" });
  if (value.bot_mode === "dedicated" && value.dedicated_token.length < 20) context.addIssue({ code: "custom", message: "bot_token" });
  if (value.mode === "ip" && !value.allowed_cidr.trim()) context.addIssue({ code: "custom", message: "cidr" });
  if (value.mode === "location" && value.extra_geofences.some((fence) => fence.latitude === "" || fence.longitude === "" || !Number.isFinite(Number(fence.latitude)) || !Number.isFinite(Number(fence.longitude)) || Math.abs(Number(fence.latitude)) > 90 || Math.abs(Number(fence.longitude)) > 180)) context.addIssue({ code: "custom", message: "coordinates" });
  if (value.mode === "location" && (
    value.latitude === "" || value.longitude === "" ||
    !Number.isFinite(Number(value.latitude)) || !Number.isFinite(Number(value.longitude)) ||
    Math.abs(Number(value.latitude)) > 90 || Math.abs(Number(value.longitude)) > 180
  )) context.addIssue({ code: "custom", message: "coordinates" });
});

export default function NewCompanyPage() {
  const [data, setData] = useState<WizardData>(initialData);
  const [step, setStep] = useState(1);
  const [loaded, setLoaded] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [slugCheck, setSlugCheck] = useState<{ slug: string; available: boolean } | null>(null);
  const [message, setMessage] = useState("");
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [success, setSuccess] = useState<{ slug: string; status: string } | null>(null);
  const [locale] = useState<"fa" | "en">(() => typeof document !== "undefined" && document.documentElement.lang === "en" ? "en" : "fa");
  const slugAvailable = slugCheck?.slug === data.slug ? slugCheck.available : null;
  const t = locale === "en" ? en.companyWizard : fa.companyWizard;
  const logoText = locale === "en" ? en.logoUpload : fa.logoUpload;

  function update<K extends keyof WizardData>(key: K, value: WizardData[K]) {
    setData((current) => ({ ...current, [key]: value }));
  }

  useEffect(() => {
    fetch("/api/v1/companies/draft")
      .then((response) => response.ok ? response.json() : { payload: {} })
      .then((result) => {
        const draft = result.payload ?? {};
        const { step: draftStep, ...saved } = draft;
        setData((current) => ({ ...current, ...saved, dedicated_token: "", terms_accepted: false }));
        if (Number.isInteger(draftStep) && draftStep >= 1 && draftStep <= 5) setStep(draftStep);
      })
      .catch(() => setMessage(fa.companyWizard.error))
      .finally(() => setLoaded(true));
  }, []);

  useEffect(() => {
    if (!loaded || success) return;
    const timer = setTimeout(() => {
      const saved = Object.fromEntries(
        Object.entries(data).filter(([key]) => key !== "dedicated_token" && key !== "terms_accepted"),
      );
      fetch("/api/v1/companies/draft", {
        method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ payload: { ...saved, step } }),
      }).catch(() => undefined);
    }, 800);
    return () => clearTimeout(timer);
  }, [data, loaded, step, success]);

  useEffect(() => {
    if (!/^[a-z0-9](?:[a-z0-9-]{1,62}[a-z0-9])?$/.test(data.slug) || data.slug.includes("--")) {
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => {
      fetch(`/api/v1/companies/slug-available?slug=${encodeURIComponent(data.slug)}`, { signal: controller.signal })
        .then((response) => response.ok ? response.json() : { available: false })
        .then((result) => setSlugCheck({ slug: data.slug, available: result.available }))
        .catch(() => undefined);
    }, 400);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [data.slug]);

  function toggleDay(key: "weekend_days" | "half_day_weekdays", day: number) {
    const days = data[key];
    update(key, days.includes(day) ? days.filter((item) => item !== day) : [...days, day]);
  }

  function validStep(): boolean {
    if (step === 1) return data.name.trim().length >= 2 && /^[a-z0-9](?:[a-z0-9-]{1,62}[a-z0-9])?$/.test(data.slug) && !data.slug.includes("--") && slugAvailable !== false;
    if (step === 2) return data.work_end > data.work_start && !data.weekend_days.some((day) => data.half_day_weekdays.includes(day));
    if (step === 3) return data.mode === "ip" ? data.allowed_cidr.trim().length > 0 :
      data.latitude !== "" && data.longitude !== "" && Number.isFinite(Number(data.latitude)) && Number.isFinite(Number(data.longitude)) &&
      Math.abs(Number(data.latitude)) <= 90 && Math.abs(Number(data.longitude)) <= 180 && data.radius_meters >= 20 && data.radius_meters <= 5000;
    if (step === 4) return data.bot_mode === "shared" || data.dedicated_token.length >= 20;
    return data.terms_accepted;
  }

  async function submit() {
    if (!data.terms_accepted) { setMessage(t.needTerms); return; }
    if (!companySchema.safeParse(data).success || !validStep()) { setMessage(t.invalidStep); return; }
    setSubmitting(true);
    setMessage("");
    const payload = Object.fromEntries(Object.entries(data).filter(([key]) => !["terms_accepted", "extra_ip_ranges", "extra_geofences"].includes(key)));
    const response = await fetch("/api/v1/companies", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...payload,
        allowed_cidr: data.mode === "ip" ? data.allowed_cidr : null,
        ip_ranges: data.mode === "ip" ? [{ cidr: data.allowed_cidr, label: "Primary network" }, ...data.extra_ip_ranges] : null,
        geofences: data.mode === "location" ? [{ name: "Primary location", latitude: Number(data.latitude), longitude: Number(data.longitude), radius_meters: data.radius_meters }, ...data.extra_geofences.map((fence) => ({ ...fence, latitude: Number(fence.latitude), longitude: Number(fence.longitude) }))] : null,
        latitude: data.mode === "location" ? Number(data.latitude) : null,
        longitude: data.mode === "location" ? Number(data.longitude) : null,
        radius_meters: data.mode === "location" ? data.radius_meters : null,
        dedicated_token: data.bot_mode === "dedicated" ? data.dedicated_token : null,
      }),
    }).catch(() => null);
    if (!response?.ok) { setSubmitting(false); setMessage(t.error); return; }
    const result = await response.json();
    if (logoFile) {
      const uploaded = await fetch(`/api/v1/companies/${encodeURIComponent(result.slug)}/logo`, {
        method: "POST", headers: { "Content-Type": logoFile.type }, body: logoFile,
      }).catch(() => null);
      if (!uploaded?.ok) setMessage(logoText.error);
    }
    setSubmitting(false);
    setSuccess({ slug: result.slug, status: result.status });
  }

  function locate() {
    navigator.geolocation?.getCurrentPosition(
      (position) => setData((current) => ({ ...current, latitude: String(position.coords.latitude), longitude: String(position.coords.longitude) })),
      () => setMessage(t.locationError),
      { enableHighAccuracy: true, timeout: 10000 },
    );
  }

  async function detectIp() {
    const response = await fetch("/api/v1/network/my-ip").catch(() => null);
    if (response?.ok) update("allowed_cidr", (await response.json()).ip);
  }

  const weekdays = [t.saturday, t.sunday, t.monday, t.tuesday, t.wednesday, t.thursday, t.friday];
  const dayNumbers = [5, 6, 0, 1, 2, 3, 4];
  const inputClass = "mt-2 block w-full rounded border p-2";
  if (!loaded) return <main className="mx-auto max-w-3xl p-8" aria-busy="true">{t.loading}</main>;
  if (success) return <main className="mx-auto max-w-3xl p-8">
    <h1 className="text-3xl font-bold">{success.status === "pending_review" ? t.pending : t.success}</h1>
    {message && <p role="status" className="mt-4">{message}</p>}
    {success.status === "active" && <Link href={`/c/${success.slug}/admin`} className="mt-6 inline-block rounded bg-[var(--primary)] px-4 py-2 text-white">{t.enterAdmin}</Link>}
  </main>;

  return <main className="mx-auto max-w-3xl p-8" dir={locale === "fa" ? "rtl" : "ltr"}>
    <h1 className="text-3xl font-bold">{t.title}</h1>
    <p className="mt-2 text-sm">{t.step} {step} {t.of} 5</p>
    <ol className="mt-5 grid grid-cols-5 gap-2" aria-label={t.step}>
      {[1, 2, 3, 4, 5].map((number) => <li key={number} aria-current={step === number ? "step" : undefined} className={`rounded border p-2 text-center ${step === number ? "bg-[var(--primary)] text-white" : ""}`}>{number}</li>)}
    </ol>
    <section className="mt-7 space-y-4 rounded-2xl border p-6">
      {step === 1 && <>
        <label className="block">{t.name}<input className={inputClass} value={data.name} onChange={(event) => update("name", event.target.value)} /></label>
        <label className="block">{t.nameEn}<input className={inputClass} value={data.name_en} onChange={(event) => update("name_en", event.target.value)} /></label>
        <label className="block">{t.slug}<input dir="ltr" className={inputClass} value={data.slug} onChange={(event) => update("slug", event.target.value.toLowerCase())} /></label>
        {slugAvailable !== null && <p aria-live="polite">{slugAvailable ? t.slugAvailable : t.slugUnavailable}</p>}
        <label className="block">{t.industry}<input className={inputClass} value={data.industry} onChange={(event) => update("industry", event.target.value)} /></label>
        <label className="block">{t.employeeCount}<input className={inputClass} value={data.employee_count_range} onChange={(event) => update("employee_count_range", event.target.value)} /></label>
        <label className="block">{t.city}<input className={inputClass} value={data.city} onChange={(event) => update("city", event.target.value)} /></label>
        <label className="block">{t.phone}<input dir="ltr" className={inputClass} value={data.phone} onChange={(event) => update("phone", event.target.value)} /></label>
        <label className="block">{t.registrationId}<input className={inputClass} value={data.registration_id} onChange={(event) => update("registration_id", event.target.value)} /></label>
        <label className="block">{logoText.label}<input type="file" accept="image/png,image/jpeg,image/webp" className={inputClass} onChange={(event) => { const file = event.target.files?.[0] ?? null; setLogoFile(file && file.size <= 2_097_152 && ["image/png", "image/jpeg", "image/webp"].includes(file.type) ? file : null); if (file && (file.size > 2_097_152 || !["image/png", "image/jpeg", "image/webp"].includes(file.type))) setMessage(logoText.label); }} /></label>
      </>}
      {step === 2 && <>
        <label className="block">{t.timezone}<input dir="ltr" className={inputClass} value={data.timezone} onChange={(event) => update("timezone", event.target.value)} /></label>
        <fieldset><legend>{t.weekend}</legend><div className="mt-2 flex flex-wrap gap-3">{dayNumbers.map((day, index) => <label key={day} className="flex items-center gap-2"><input type="checkbox" checked={data.weekend_days.includes(day)} onChange={() => toggleDay("weekend_days", day)} />{weekdays[index]}</label>)}</div></fieldset>
        <fieldset><legend>{t.halfDay}</legend><div className="mt-2 flex flex-wrap gap-3">{dayNumbers.map((day, index) => <label key={day} className="flex items-center gap-2"><input type="checkbox" checked={data.half_day_weekdays.includes(day)} onChange={() => toggleDay("half_day_weekdays", day)} />{weekdays[index]}</label>)}</div></fieldset>
        <div className="grid gap-4 sm:grid-cols-3">
          <label>{t.workStart}<input type="time" className={inputClass} value={data.work_start} onChange={(event) => update("work_start", event.target.value)} /></label>
          <label>{t.workEnd}<input type="time" className={inputClass} value={data.work_end} onChange={(event) => update("work_end", event.target.value)} /></label>
          <label>{t.lateGrace}<input type="number" min="0" max="180" className={inputClass} value={data.late_grace_minutes} onChange={(event) => update("late_grace_minutes", Number(event.target.value))} /></label>
        </div>
      </>}
      {step === 3 && <>
        <fieldset><legend>{t.mode}</legend><div className="mt-3 grid gap-3 sm:grid-cols-2">
          <label className="rounded border p-4"><input type="radio" checked={data.mode === "ip"} onChange={() => update("mode", "ip")} /> {t.ip}</label>
          <label className="rounded border p-4"><input type="radio" checked={data.mode === "location"} onChange={() => update("mode", "location")} /> {t.location}</label>
        </div></fieldset>
        {data.mode === "ip" ? <>
          <label className="block">{t.cidr}<input dir="ltr" className={inputClass} value={data.allowed_cidr} onChange={(event) => update("allowed_cidr", event.target.value)} /></label>
          <button type="button" onClick={detectIp} className="rounded border px-4 py-2">{t.myIp}</button>
          {/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(data.allowed_cidr) && <p role="note">{t.privateIpWarning}</p>}
          {data.extra_ip_ranges.map((range, index) => <div key={index} className="grid gap-2 rounded border p-3 sm:grid-cols-[1fr_1fr_auto]">
            <label>{t.rangeLabel}<input className={inputClass} value={range.label} onChange={(event) => update("extra_ip_ranges", data.extra_ip_ranges.map((item, position) => position === index ? { ...item, label: event.target.value } : item))} /></label>
            <label>{t.cidr}<input dir="ltr" className={inputClass} value={range.cidr} onChange={(event) => update("extra_ip_ranges", data.extra_ip_ranges.map((item, position) => position === index ? { ...item, cidr: event.target.value } : item))} /></label>
            <button type="button" onClick={() => update("extra_ip_ranges", data.extra_ip_ranges.filter((_, position) => position !== index))} className="rounded border px-3">{t.remove}</button>
          </div>)}
          <button type="button" disabled={data.extra_ip_ranges.length >= 9} onClick={() => update("extra_ip_ranges", [...data.extra_ip_ranges, { cidr: "", label: "" }])} className="rounded border px-3 py-2">{t.addRange}</button>
        </> : <div className="space-y-3">
          <label className="block">{t.latitude}<input dir="ltr" type="number" step="any" className={inputClass} value={data.latitude} onChange={(event) => update("latitude", event.target.value)} /></label>
          <label className="block">{t.longitude}<input dir="ltr" type="number" step="any" className={inputClass} value={data.longitude} onChange={(event) => update("longitude", event.target.value)} /></label>
          <label className="block">{t.radius}<input type="number" min="20" max="5000" className={inputClass} value={data.radius_meters} onChange={(event) => update("radius_meters", Number(event.target.value))} /></label>
          <button type="button" onClick={locate} className="rounded border px-4 py-2">{t.myLocation}</button>
          <LocationPickerMap latitude={data.latitude === "" ? null : Number(data.latitude)} longitude={data.longitude === "" ? null : Number(data.longitude)} radiusMeters={data.radius_meters} onPick={(latitude, longitude) => setData((current) => ({ ...current, latitude: String(latitude), longitude: String(longitude) }))} label={t.location} />
          {data.extra_geofences.map((fence, index) => <div key={index} className="grid gap-2 rounded border p-3 sm:grid-cols-2">
            <label>{t.branchName}<input className={inputClass} value={fence.name} onChange={(event) => update("extra_geofences", data.extra_geofences.map((item, position) => position === index ? { ...item, name: event.target.value } : item))} /></label>
            <label>{t.radius}<input type="number" min="20" max="5000" className={inputClass} value={fence.radius_meters} onChange={(event) => update("extra_geofences", data.extra_geofences.map((item, position) => position === index ? { ...item, radius_meters: Number(event.target.value) } : item))} /></label>
            <label>{t.latitude}<input dir="ltr" type="number" step="any" className={inputClass} value={fence.latitude} onChange={(event) => update("extra_geofences", data.extra_geofences.map((item, position) => position === index ? { ...item, latitude: event.target.value } : item))} /></label>
            <label>{t.longitude}<input dir="ltr" type="number" step="any" className={inputClass} value={fence.longitude} onChange={(event) => update("extra_geofences", data.extra_geofences.map((item, position) => position === index ? { ...item, longitude: event.target.value } : item))} /></label>
            <button type="button" onClick={() => update("extra_geofences", data.extra_geofences.filter((_, position) => position !== index))} className="rounded border px-3 py-2">{t.remove}</button>
          </div>)}
          <button type="button" disabled={data.extra_geofences.length >= 9} onClick={() => update("extra_geofences", [...data.extra_geofences, { name: "", latitude: "", longitude: "", radius_meters: 100 }])} className="rounded border px-3 py-2">{t.addBranch}</button>
        </div>}
      </>}
      {step === 4 && <>
        <fieldset><legend>{t.bot}</legend><div className="mt-3 grid gap-3 sm:grid-cols-2">
          <label className="rounded border p-4"><input type="radio" checked={data.bot_mode === "shared"} onChange={() => update("bot_mode", "shared")} /> {t.sharedBot}</label>
          <label className="rounded border p-4"><input type="radio" checked={data.bot_mode === "dedicated"} onChange={() => update("bot_mode", "dedicated")} /> {t.dedicatedBot}</label>
        </div></fieldset>
        {data.bot_mode === "dedicated" && <label className="block">{t.botToken}<input dir="ltr" type="password" className={inputClass} value={data.dedicated_token} onChange={(event) => update("dedicated_token", event.target.value)} autoComplete="off" /><span className="mt-2 block text-sm">{t.botTokenNote}</span></label>}
      </>}
      {step === 5 && <>
        <h2 className="text-xl font-semibold">{t.review}</h2>
        <dl className="grid grid-cols-2 gap-3"><dt>{t.name}</dt><dd>{data.name}</dd><dt>{t.slug}</dt><dd dir="ltr">{data.slug}</dd><dt>{t.mode}</dt><dd>{data.mode === "ip" ? t.ip : t.location}</dd><dt>{t.bot}</dt><dd>{data.bot_mode === "shared" ? t.sharedBot : t.dedicatedBot}</dd></dl>
        <label className="flex items-center gap-2"><input type="checkbox" checked={data.terms_accepted} onChange={(event) => update("terms_accepted", event.target.checked)} />{t.terms}</label>
        <Link href="/terms" target="_blank" className="underline">{t.termsLink}</Link>
      </>}
      <div className="flex justify-between gap-3 pt-4">
        <button type="button" disabled={step === 1 || submitting} onClick={() => { setStep(step - 1); setMessage(""); }} className="rounded border px-4 py-2 disabled:opacity-40">{t.previous}</button>
        {step < 5 ? <button type="button" onClick={() => { if (validStep()) { setStep(step + 1); setMessage(""); } else setMessage(t.invalidStep); }} className="rounded bg-[var(--primary)] px-4 py-2 text-white">{t.next}</button> :
          <button type="button" disabled={submitting} onClick={submit} className="rounded bg-[var(--primary)] px-4 py-2 text-white disabled:opacity-40">{submitting ? t.saving : t.submit}</button>}
      </div>
      {message && <p role="alert" aria-live="polite">{message}</p>}
    </section>
  </main>;
}
