"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { z } from "zod";
import { Card, PageHeader, Badge } from "@/components/ui/kit";
import { PhoneVerify } from "@/components/phone-verify";
import { api } from "@/lib/api";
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
  selected_features: string[];
};

const initialData: WizardData = {
  name: "", name_en: "", slug: "", industry: "", employee_count_range: "", city: "",
  phone: "", registration_id: "", timezone: "Asia/Tehran", weekend_days: [4],
  half_day_weekdays: [3], work_start: "09:00", work_end: "17:00", late_grace_minutes: 15,
  mode: "ip", allowed_cidr: "", extra_ip_ranges: [], extra_geofences: [], latitude: "", longitude: "", radius_meters: 100,
  bot_mode: "shared", dedicated_token: "", terms_accepted: false, selected_features: [],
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
  const [phoneOk, setPhoneOk] = useState<boolean | null>(null);
  useEffect(() => { fetch("/api/v1/auth/phone/status").then((r) => (r.ok ? r.json() : null)).then((b) => setPhoneOk(b ? Boolean(b.phone_verified) : true)).catch(() => setPhoneOk(true)); }, []);
  const [loaded, setLoaded] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [slugCheck, setSlugCheck] = useState<{ slug: string; available: boolean } | null>(null);
  const [message, setMessage] = useState("");
  const [tried, setTried] = useState(false);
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

  const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{1,62}[a-z0-9])?$/;
  const coordOk = data.latitude !== "" && data.longitude !== "" && Number.isFinite(Number(data.latitude)) && Number.isFinite(Number(data.longitude)) && Math.abs(Number(data.latitude)) <= 90 && Math.abs(Number(data.longitude)) <= 180;
  const errs: Record<string, string> = {};
  if (data.name.trim().length < 2) errs.name = "نام شرکت حداقل ۲ نویسه باشد.";
  if (!SLUG_RE.test(data.slug) || data.slug.includes("--")) errs.slug = "فقط حروف کوچک انگلیسی، عدد و خط تیره؛ ۳ تا ۶۴ نویسه، بدون شروع/پایان با خط تیره و بدون «--».";
  else if (slugAvailable === false) errs.slug = "این شناسه قبلاً گرفته شده است.";
  if (data.work_end <= data.work_start) errs.hours = "پایان کار باید بعد از شروع کار باشد.";
  if (data.weekend_days.some((d) => data.half_day_weekdays.includes(d))) errs.days = "یک روز نمی‌تواند هم تعطیل و هم نیمه‌وقت باشد.";
  if (data.mode === "ip" && !data.allowed_cidr.trim()) errs.cidr = "حداقل یک شبکه (CIDR) وارد کنید؛ دکمه‌ی «IP من» را بزنید.";
  if (data.mode === "location" && !coordOk) errs.coords = "روی نقشه کلیک کنید یا موقعیت من را بگیرید.";
  if (data.bot_mode === "dedicated" && data.dedicated_token.length < 20) errs.token = "توکن بات معتبر نیست (از BotFather بگیرید).";
  const stepKeys: Record<number, string[]> = { 1: ["name", "slug"], 2: ["hours", "days"], 3: ["cidr", "coords"], 4: ["token"] };
  const show = (k: string) => (tried && errs[k] ? errs[k] : "");
  const go = (n: number) => { setStep(n); setTried(false); setMessage(""); window.scrollTo({ top: 0 }); };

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
    const payload = Object.fromEntries(Object.entries(data).filter(([key]) => !["terms_accepted", "extra_ip_ranges", "extra_geofences", "selected_features"].includes(key)));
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
        requested_features: data.selected_features,
      }),
    }).catch(() => null);
    if (response?.status === 403 && (await response.clone().json().catch(() => ({}))).detail === "phone_verification_required") { setSubmitting(false); setPhoneOk(false); return; }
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
  const stepNames = ["شرکت", "ساعت کار", "روش حضور", "بات", "بازبینی"];
  const err = (k: string) => <div className={`form-msg${show(k) ? " err" : ""}`} role="alert">{show(k)}</div>;
  const upd = <K extends "extra_ip_ranges" | "extra_geofences">(key: K, idx: number, patch: Partial<WizardData[K][number]>) =>
    update(key, (data[key] as object[]).map((it, p) => (p === idx ? { ...it, ...patch } : it)) as WizardData[K]);

  if (!loaded) return <div aria-busy="true" className="skeleton" style={{ height: 240 }} />;
  if (success) return (
    <>
      <PageHeader title={success.status === "pending_review" ? t.pending : t.success} />
      <Card title="قدم‌های بعدی">
        {message && <p role="status" className="muted">{message}</p>}
        <ol className="u-copy"><li>کارمندان را دعوت کنید یا فایل CSV/Excel را وارد کنید.</li><li>بات تلگرام را تنظیم کنید و لینک اتصال را بدهید.</li><li>سیاست حضور را در صورت نیاز تنظیم کنید.</li></ol>
        <div className="header-actions">
          {success.status === "active" && <Link href={`/c/${success.slug}/admin`} className="btn primary">{t.enterAdmin}</Link>}
          <Link href="/dashboard" className="btn ghost">داشبورد</Link>
        </div>
      </Card>
    </>
  );

  const modeCard = (on: boolean, onPick: () => void, title: string, hint: string) => (
    <button type="button" role="radio" aria-checked={on} onClick={onPick} className={`card${on ? " card--primary" : ""}`} style={{ textAlign: "start", cursor: "pointer", outline: on ? "2px solid var(--purple)" : undefined }}>
      <b>{title}</b><div className="muted">{hint}</div>
    </button>
  );
  const dayChips = (key: "weekend_days" | "half_day_weekdays") => (
    <div className="chips">{dayNumbers.map((d, i) => <button key={d} type="button" aria-pressed={data[key].includes(d)} className={`chip${data[key].includes(d) ? " active" : ""}`} onClick={() => toggleDay(key, d)}>{weekdays[i]}</button>)}</div>
  );

  if (phoneOk === false) return <div dir="rtl"><PageHeader title={t.title} sub="پیش از ساخت شرکت، موبایل خود را تأیید کنید" /><PhoneVerify onVerified={() => setPhoneOk(true)} /></div>;
  return (
    <div dir={locale === "fa" ? "rtl" : "ltr"}>
      <PageHeader title={t.title} sub={`${t.step} ${step} ${t.of} 5 — پیش‌نویس خودکار ذخیره می‌شود`} />
      <div className="chips" role="list" aria-label={t.step}>
        {stepNames.map((l, i) => <button key={l} role="listitem" type="button" disabled={i + 1 > step} aria-current={step === i + 1 ? "step" : undefined} className={`chip${step === i + 1 ? " active" : ""}`} onClick={() => go(i + 1)}>{i + 1}. {l}</button>)}
      </div>
      <Card>
        <div className="form">
          {step === 1 && <>
            <div className="form-grid">
              <label className="field"><span>{t.name} *</span><input value={data.name} aria-invalid={!!show("name")} onChange={(e) => update("name", e.target.value)} />{err("name")}</label>
              <label className="field"><span>{t.nameEn}</span><input dir="ltr" value={data.name_en} onChange={(e) => update("name_en", e.target.value)} /></label>
            </div>
            <label className="field"><span>{t.slug} *</span><input dir="ltr" value={data.slug} aria-invalid={!!show("slug")} onChange={(e) => update("slug", e.target.value.toLowerCase())} />
              <span className="muted" dir="ltr">{data.slug || "your-company"}.attendhub.app</span>
              {slugAvailable !== null && !errs.slug && <Badge tone={slugAvailable ? "green" : "red"} dot>{slugAvailable ? t.slugAvailable : t.slugUnavailable}</Badge>}
              {err("slug")}</label>
            <div className="form-grid">
              <label className="field"><span>{t.industry}</span><input value={data.industry} onChange={(e) => update("industry", e.target.value)} /></label>
              <label className="field"><span>{t.employeeCount}</span><input value={data.employee_count_range} onChange={(e) => update("employee_count_range", e.target.value)} /></label>
              <label className="field"><span>{t.city}</span><input value={data.city} onChange={(e) => update("city", e.target.value)} /></label>
              <label className="field"><span>{t.phone}</span><input dir="ltr" value={data.phone} onChange={(e) => update("phone", e.target.value)} /></label>
              <label className="field"><span>{t.registrationId}</span><input value={data.registration_id} onChange={(e) => update("registration_id", e.target.value)} /></label>
              <label className="field"><span>{logoText.label}</span><input type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => { const f = e.target.files?.[0] ?? null; const ok = !!f && f.size <= 2_097_152 && ["image/png", "image/jpeg", "image/webp"].includes(f.type); setLogoFile(ok ? f : null); if (f && !ok) setMessage("لوگو باید PNG/JPEG/WebP و حداکثر ۲ مگابایت باشد."); }} /></label>
            </div>
          </>}
          {step === 2 && <>
            <label className="field"><span>{t.timezone}</span><input dir="ltr" value={data.timezone} onChange={(e) => update("timezone", e.target.value)} /></label>
            <div className="field"><span>{t.weekend}</span>{dayChips("weekend_days")}</div>
            <div className="field"><span>{t.halfDay}</span>{dayChips("half_day_weekdays")}{err("days")}</div>
            <div className="form-grid">
              <label className="field"><span>{t.workStart}</span><input type="time" value={data.work_start} onChange={(e) => update("work_start", e.target.value)} /></label>
              <label className="field"><span>{t.workEnd}</span><input type="time" value={data.work_end} onChange={(e) => update("work_end", e.target.value)} /></label>
              <label className="field"><span>{t.lateGrace}</span><input type="number" min={0} max={180} value={data.late_grace_minutes} onChange={(e) => update("late_grace_minutes", Number(e.target.value))} /></label>
            </div>
            {err("hours")}
          </>}
          {step === 3 && <>
            <div className="form-grid" role="radiogroup" aria-label={t.mode}>
              {modeCard(data.mode === "ip", () => update("mode", "ip"), t.ip, "ثبت حضور فقط از شبکه‌ی (Wi‑Fi) شرکت")}
              {modeCard(data.mode === "location", () => update("mode", "location"), t.location, "ثبت حضور فقط داخل محدوده‌ی جغرافیایی")}
            </div>
            {data.mode === "ip" ? <>
              <label className="field"><span>{t.cidr}</span><input dir="ltr" placeholder="203.0.113.0/24" value={data.allowed_cidr} aria-invalid={!!show("cidr")} onChange={(e) => update("allowed_cidr", e.target.value)} />{err("cidr")}</label>
              <div className="header-actions"><button type="button" className="btn ghost" onClick={detectIp}>{t.myIp}</button></div>
              {/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(data.allowed_cidr) && <p role="note" className="muted">{t.privateIpWarning}</p>}
              {data.extra_ip_ranges.map((r, i) => (
                <div key={i} className="form-grid">
                  <label className="field"><span>{t.rangeLabel}</span><input value={r.label} onChange={(e) => upd("extra_ip_ranges", i, { label: e.target.value })} /></label>
                  <label className="field"><span>{t.cidr}</span><input dir="ltr" value={r.cidr} onChange={(e) => upd("extra_ip_ranges", i, { cidr: e.target.value })} /></label>
                  <button type="button" className="btn danger" onClick={() => update("extra_ip_ranges", data.extra_ip_ranges.filter((_, p) => p !== i))}>{t.remove}</button>
                </div>))}
              <div className="header-actions"><button type="button" className="btn ghost" disabled={data.extra_ip_ranges.length >= 9} onClick={() => update("extra_ip_ranges", [...data.extra_ip_ranges, { cidr: "", label: "" }])}>{t.addRange}</button></div>
            </> : <>
              <div className="form-grid">
                <label className="field"><span>{t.latitude}</span><input dir="ltr" type="number" step="any" value={data.latitude} onChange={(e) => update("latitude", e.target.value)} /></label>
                <label className="field"><span>{t.longitude}</span><input dir="ltr" type="number" step="any" value={data.longitude} onChange={(e) => update("longitude", e.target.value)} /></label>
                <label className="field"><span>{t.radius}</span><input type="number" min={20} max={5000} value={data.radius_meters} onChange={(e) => update("radius_meters", Number(e.target.value))} /></label>
              </div>
              {err("coords")}
              <div className="header-actions"><button type="button" className="btn ghost" onClick={locate}>{t.myLocation}</button></div>
              <LocationPickerMap latitude={data.latitude === "" ? null : Number(data.latitude)} longitude={data.longitude === "" ? null : Number(data.longitude)} radiusMeters={data.radius_meters} onPick={(la, lo) => setData((c) => ({ ...c, latitude: String(la), longitude: String(lo) }))} label={t.location} />
              {data.extra_geofences.map((f, i) => (
                <div key={i} className="form-grid">
                  <label className="field"><span>{t.branchName}</span><input value={f.name} onChange={(e) => upd("extra_geofences", i, { name: e.target.value })} /></label>
                  <label className="field"><span>{t.radius}</span><input type="number" min={20} max={5000} value={f.radius_meters} onChange={(e) => upd("extra_geofences", i, { radius_meters: Number(e.target.value) })} /></label>
                  <label className="field"><span>{t.latitude}</span><input dir="ltr" type="number" step="any" value={f.latitude} onChange={(e) => upd("extra_geofences", i, { latitude: e.target.value })} /></label>
                  <label className="field"><span>{t.longitude}</span><input dir="ltr" type="number" step="any" value={f.longitude} onChange={(e) => upd("extra_geofences", i, { longitude: e.target.value })} /></label>
                  <button type="button" className="btn danger" onClick={() => update("extra_geofences", data.extra_geofences.filter((_, p) => p !== i))}>{t.remove}</button>
                </div>))}
              <div className="header-actions"><button type="button" className="btn ghost" disabled={data.extra_geofences.length >= 9} onClick={() => update("extra_geofences", [...data.extra_geofences, { name: "", latitude: "", longitude: "", radius_meters: 100 }])}>{t.addBranch}</button></div>
            </>}
          </>}
          {step === 4 && <>
            <div className="form-grid" role="radiogroup" aria-label={t.bot}>
              {modeCard(data.bot_mode === "shared", () => update("bot_mode", "shared"), t.sharedBot, "بدون نیاز به ساخت بات؛ سریع‌ترین راه")}
              {modeCard(data.bot_mode === "dedicated", () => update("bot_mode", "dedicated"), t.dedicatedBot, "بات اختصاصی با نام و آواتار شرکت")}
            </div>
            {data.bot_mode === "dedicated" && <>
              <ol className="muted u-copy"><li>در تلگرام با @BotFather گفتگو کنید و دستور /newbot را بزنید.</li><li>توکن دریافتی را اینجا بچسبانید.</li></ol>
              <label className="field"><span>{t.botToken}</span><input dir="ltr" type="password" autoComplete="off" value={data.dedicated_token} aria-invalid={!!show("token")} onChange={(e) => update("dedicated_token", e.target.value)} /><span className="muted">{t.botTokenNote}</span>{err("token")}</label>
            </>}
          </>}
          {step === 5 && <>
            <h2>{t.review}</h2>
            {([[1, t.name, data.name], [1, t.slug, data.slug], [2, "ساعت کار", `${data.work_start} – ${data.work_end}`], [3, t.mode, data.mode === "ip" ? `${t.ip}: ${data.allowed_cidr}` : `${t.location} (${data.radius_meters}m)`], [4, t.bot, data.bot_mode === "shared" ? t.sharedBot : t.dedicatedBot]] as [number, string, string][]).map(([n, l, v]) => (
              <div key={l} className="header-actions"><span className="muted">{l}</span><b dir="auto">{v}</b><button type="button" className="btn ghost" onClick={() => go(n)}>ویرایش</button></div>))}
            <RegisterFeaturePicker selected={data.selected_features} onChange={(ids) => update("selected_features", ids)} />
            <label className="field"><span><input type="checkbox" checked={data.terms_accepted} onChange={(e) => update("terms_accepted", e.target.checked)} /> {t.terms}</span></label>
            <Link href="/terms" target="_blank">{t.termsLink}</Link>
          </>}
          <div className={`form-msg${message ? " err" : ""}`} role="alert">{message}</div>
          <div className="modal-actions">
            {step < 5
              ? <button type="button" className="btn primary" onClick={() => { const bad = stepKeys[step].some((k) => errs[k]); if (bad) { setTried(true); setMessage(t.invalidStep); } else go(step + 1); }}>{t.next}</button>
              : <button type="button" className="btn primary" disabled={submitting} aria-busy={submitting} onClick={submit}>{submitting ? t.saving : t.submit}</button>}
            <button type="button" className="btn ghost" disabled={step === 1 || submitting} onClick={() => go(step - 1)}>{t.previous}</button>
          </div>
        </div>
      </Card>
    </div>
  );
}


type CatalogFeature = { id: string; name: string; description: string; monthly_price_toman: number; status: "available" | "soon" };

function RegisterFeaturePicker({ selected, onChange }: { selected: string[]; onChange: (ids: string[]) => void }) {
  const [catalog, setCatalog] = useState<CatalogFeature[] | null>(null);
  useEffect(() => { api<CatalogFeature[]>("/companies/features-catalog").then(setCatalog).catch(() => setCatalog([])); }, []);
  if (!catalog || catalog.length === 0) return null;
  const total = catalog.filter((f) => selected.includes(f.id)).reduce((sum, f) => sum + f.monthly_price_toman, 0);
  function toggle(id: string) {
    onChange(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]);
  }
  return (
    <div className="field">
      <span>امکانات اضافه (اختیاری)</span>
      {catalog.map((f) => (
        <label key={f.id} className="header-actions" style={{ opacity: f.status === "soon" ? 0.55 : 1 }}>
          <input type="checkbox" disabled={f.status === "soon"} checked={selected.includes(f.id)} onChange={() => toggle(f.id)} />
          <span className="muted">{f.name}{f.status === "soon" ? " (به‌زودی)" : ""}</span>
          <b dir="auto">{f.monthly_price_toman.toLocaleString("fa-IR")} ت/ماه</b>
        </label>
      ))}
      {selected.length > 0 && <p className="muted">جمع امکانات اضافه: {total.toLocaleString("fa-IR")} تومان در ماه (پس از ثبت، فعال‌سازی نهایی با تأیید پشتیبانی است)</p>}
    </div>
  );
}
