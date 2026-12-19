"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import LocationPickerMap from "@/components/location-picker-map";
import { Icon } from "@/components/ui/icon";
import { Badge, Card, ErrorState, PageHeader, Skeleton } from "@/components/ui/kit";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/api";
import { useSlug } from "@/lib/use-slug";

type Mode = "ip" | "location" | "ip_or_location" | "ip_and_location" | "any";
type IpRange = { cidr: string; label: string };
type Fence = { name: string; latitude: string; longitude: string; radius_meters: number };
type Policy = { mode: Mode; allowed_cidr: string | null; latitude: string | null; longitude: string | null; radius_meters: number | null; ip_ranges: { cidr: string; label: string | null }[]; geofences: { name: string; latitude: number | string; longitude: number | string; radius_meters: number }[] };
type Audit = { action: string; created_at: string };
type TestResult = { allowed: boolean; reason: string; distance_meters?: number | null; ip_allowed?: boolean | null; location_allowed?: boolean | null };

const NEEDS_IP: Mode[] = ["ip", "ip_or_location", "ip_and_location"];
const NEEDS_LOCATION: Mode[] = ["location", "ip_or_location", "ip_and_location"];

const CIDR_RE = /^(\d{1,3}\.){3}\d{1,3}(\/(\d|[12]\d|3[0-2]))?$/;
const octetsOk = (v: string) => v.split("/")[0].split(".").every((o) => Number(o) <= 255);
const REASON_FA: Record<string, string> = {
  within_allowed_network: "اتصال شما داخل شبکه‌ی مجاز است.",
  outside_allowed_network: "اتصال شما خارج از شبکه‌ی مجاز است.",
  within_geofence: "موقعیت شما داخل محدوده‌ی مجاز است.",
  location_rejected: "موقعیت رد شد (خارج از محدوده یا دقت/تازگی ناکافی).",
  missing_location_fix: "موقعیت دریافت نشد.",
  or_mode_failed: "نه از شبکه‌ی مجاز و نه از محدوده‌ی مجاز متصل نیستید.",
  unrestricted_mode: "این حالت هیچ محدودیتی اعمال نمی‌کند؛ همیشه مجاز است.",
};
const MODES: [Mode, string, string, string][] = [
  ["ip", "شبکه‌ی سازمان (IP)", "حضور فقط از شبکه‌ی داخلی شرکت ثبت می‌شود؛ ساده و قابل‌اعتماد برای دفتر.", "live"],
  ["location", "موقعیت جغرافیایی", "حضور فقط داخل محدوده‌ی تعیین‌شده روی نقشه ثبت می‌شود؛ مناسب شعب و کار میدانی.", "calendar"],
  ["ip_or_location", "شبکه یا موقعیت", "کافی است یکی از دو شرط برقرار باشد؛ مناسب تیم‌های دفتری و میدانی با هم.", "broadcast"],
  ["ip_and_location", "شبکه و موقعیت", "هر دو شرط با هم لازم است؛ سخت‌گیرانه‌ترین حالت.", "system"],
  ["any", "بدون محدودیت", "هیچ بررسی‌ای انجام نمی‌شود؛ ثبت از هرجا ممکن است. فقط با آگاهی از ریسک آن.", "alert"],
];

export default function PolicyPage({ params }: { params: Promise<{ slug: string }> }) {
  const slug = useSlug(params);
  const toast = useToast();
  const base = `/companies/${encodeURIComponent(slug)}`;
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const [mode, setMode] = useState<Mode>("ip");
  const [ranges, setRanges] = useState<IpRange[]>([{ cidr: "", label: "شبکه‌ی اصلی" }]);
  const [fences, setFences] = useState<Fence[]>([{ name: "دفتر مرکزی", latitude: "", longitude: "", radius_meters: 100 }]);
  const [confirmAny, setConfirmAny] = useState(false);
  const [sel, setSel] = useState(0);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [history, setHistory] = useState<Audit[]>([]);
  const [test, setTest] = useState<TestResult | null>(null);
  const [busy, setBusy] = useState<"save" | "test" | null>(null);

  const needsIp = NEEDS_IP.includes(mode);
  const needsLocation = NEEDS_LOCATION.includes(mode);

  const load = useCallback(() => {
    setFailed(false);
    api<Policy>(`${base}/attendance-policy`).then((p) => {
      setMode(p.mode);
      setConfirmAny(p.mode === "any");
      const r = (p.ip_ranges ?? []).map((x) => ({ cidr: x.cidr, label: x.label ?? "" }));
      setRanges(r.length ? r : [{ cidr: p.allowed_cidr ?? "", label: "شبکه‌ی اصلی" }]);
      const g = (p.geofences ?? []).map((x) => ({ name: x.name, latitude: String(x.latitude), longitude: String(x.longitude), radius_meters: x.radius_meters }));
      setFences(g.length ? g : [{ name: "دفتر مرکزی", latitude: p.latitude ?? "", longitude: p.longitude ?? "", radius_meters: p.radius_meters ?? 100 }]);
      setLoaded(true);
    }).catch(() => setFailed(true));
    api<Audit[]>(`${base}/audit?action=attendance_policy.updated&limit=10`).then(setHistory).catch(() => undefined);
  }, [base]);
  useEffect(load, [load]);

  function validate(): boolean {
    const e: Record<string, string> = {};
    if (needsIp) ranges.forEach((r, i) => { if (!CIDR_RE.test(r.cidr.trim()) || !octetsOk(r.cidr.trim())) e[`ip${i}`] = "IP یا CIDR معتبر وارد کنید، مثل 192.168.10.0/24"; });
    if (needsLocation) fences.forEach((f, i) => {
      if (!f.name.trim()) e[`n${i}`] = "نام محدوده را بنویسید.";
      if (f.latitude === "" || Math.abs(Number(f.latitude)) > 90) e[`la${i}`] = "عرض بین ‎-۹۰ تا ۹۰.";
      if (f.longitude === "" || Math.abs(Number(f.longitude)) > 180) e[`lo${i}`] = "طول بین ‎-۱۸۰ تا ۱۸۰.";
      if (!(f.radius_meters >= 20 && f.radius_meters <= 5000)) e[`r${i}`] = "شعاع ۲۰ تا ۵۰۰۰ متر.";
    });
    if (mode === "any" && !confirmAny) e.any = "برای تأیید حالت بدون محدودیت، تیک تأیید را بزنید.";
    setErrors(e);
    return Object.keys(e).length === 0;
  }

  async function save(ev: FormEvent) {
    ev.preventDefault();
    if (!validate()) { toast("فیلدهای مشخص‌شده را اصلاح کنید.", true); return; }
    setBusy("save");
    const body: Record<string, unknown> = { mode };
    if (needsIp) body.ip_ranges = ranges.map((r) => ({ cidr: r.cidr.trim(), label: r.label.trim() || null }));
    if (needsLocation) body.geofences = fences.map((f) => ({ name: f.name.trim(), latitude: Number(f.latitude), longitude: Number(f.longitude), radius_meters: f.radius_meters }));
    if (mode === "any") body.confirm_wide_range = true;
    try {
      const r = await api<{ engine_synced?: string }>(`${base}/attendance-policy`, { method: "PUT", json: body });
      toast(r?.engine_synced === "false" ? "ذخیره شد، ولی همگام‌سازی با موتور ناموفق بود؛ بعداً خودکار تکرار می‌شود." : "سیاست حضور ذخیره شد؛ روی ثبت‌های بعدی اعمال می‌شود.");
      setTest(null); load();
    } catch (err) { toast((err as Error).message, true); }
    setBusy(null);
  }

  async function runTest() {
    setBusy("test"); setTest(null);
    try {
      let body: Record<string, unknown> = {};
      if (needsLocation) {
        const pos = await new Promise<GeolocationPosition>((res, rej) => navigator.geolocation.getCurrentPosition(res, rej, { enableHighAccuracy: true, timeout: 10000 }));
        body = { latitude: pos.coords.latitude, longitude: pos.coords.longitude, accuracy_meters: pos.coords.accuracy, timestamp: new Date(pos.timestamp).toISOString() };
      }
      setTest(await api<TestResult>(`${base}/attendance-policy/test`, { method: "POST", json: body }));
    } catch (err) { toast(err instanceof GeolocationPositionError || (err as Error).name === "GeolocationPositionError" || typeof (err as GeolocationPositionError).code === "number" ? "دریافت موقعیت ممکن نشد؛ دسترسی موقعیت را برای مرورگر فعال کنید." : (err as Error).message, true); }
    setBusy(null);
  }

  const err = (k: string) => errors[k];
  const fe = (k: string) => <div className={`form-msg${err(k) ? " err" : ""}`} role={err(k) ? "alert" : undefined}>{err(k) ?? ""}</div>;

  if (failed) return <><PageHeader title="سیاست حضور" /><ErrorState message="دریافت سیاست حضور ناموفق بود." onRetry={load} /></>;
  if (!loaded) return <><PageHeader title="سیاست حضور" /><Skeleton kind="settings" /></>;
  const f = fences[Math.min(sel, fences.length - 1)];
  const setFence = (i: number, patch: Partial<Fence>) => setFences((c) => c.map((x, p) => (p === i ? { ...x, ...patch } : x)));

  return (
    <form onSubmit={save} noValidate>
      <PageHeader title="سیاست حضور" sub="تعیین کنید کارمندان حضور خود را از کجا می‌توانند ثبت کنند."
        actions={<><button type="button" className="btn ghost" onClick={runTest} disabled={busy !== null} aria-busy={busy === "test"}>آزمایش با اتصال/موقعیت من</button><button className="btn primary" type="submit" disabled={busy !== null} aria-busy={busy === "save"}>ذخیره‌ی سیاست</button></>} />

      {test && <div className="card" role="status" style={{ borderColor: test.allowed ? "var(--green)" : "var(--red)" }}>
        <div className="header-actions" style={{ alignItems: "center" }}>
          <Badge tone={test.allowed ? "green" : "red"} dot>{test.allowed ? "مجاز" : "غیرمجاز"}</Badge>
          <span>{REASON_FA[test.reason] ?? test.reason}{test.distance_meters == null ? "" : ` · فاصله تا نزدیک‌ترین محدوده: ${Math.round(test.distance_meters).toLocaleString("fa-IR")} متر`}</span>
        </div>
        {(test.ip_allowed != null || test.location_allowed != null) && (
          <div className="header-actions" style={{ marginTop: 8, gap: 8 }}>
            {test.ip_allowed != null && <Badge tone={test.ip_allowed ? "green" : "red"}>شبکه: {test.ip_allowed ? "مجاز" : "غیرمجاز"}</Badge>}
            {test.location_allowed != null && <Badge tone={test.location_allowed ? "green" : "red"}>موقعیت: {test.location_allowed ? "مجاز" : "غیرمجاز"}</Badge>}
          </div>
        )}
      </div>}

      <div className="grid-2" role="radiogroup" aria-label="روش کنترل حضور" style={{ marginBottom: 16 }}>
        {MODES.map(([v, t, d, ic]) => (
          <button key={v} type="button" role="radio" aria-checked={mode === v} onClick={() => setMode(v)} className={`stat${mode === v ? " active" : ""}`} style={{ textAlign: "start", borderColor: mode === v ? "var(--accent)" : undefined, boxShadow: mode === v ? "0 0 0 1px var(--accent)" : undefined }}>
            <div className="stat-icon g-purple"><Icon name={ic} /></div><div className="stat-value" style={{ fontSize: "var(--fs-md)" }}>{t}</div><div className="stat-label">{d}</div>
          </button>
        ))}
      </div>

      {mode === "any" && (
        <Card title="بدون محدودیت">
          <p className="muted u-copy">در این حالت سرور هیچ شبکه یا موقعیتی را بررسی نمی‌کند؛ هر کارمند از هر کجا می‌تواند تردد ثبت کند. قبل از فعال‌کردن، سیاست‌نامه‌ی شرکت و رضایت کارمندان را در نظر بگیرید.</p>
          <label className="field" style={{ flexDirection: "row", alignItems: "center", gap: 8, display: "flex" }}>
            <input type="checkbox" checked={confirmAny} onChange={(e) => setConfirmAny(e.target.checked)} />
            <span>ریسک «بدون محدودیت» را می‌پذیرم و می‌خواهم آن را فعال کنم.</span>
          </label>
          {fe("any")}
        </Card>
      )}

      {needsIp && (
        <Card title="رنج‌های IP مجاز">
          <div className="stack">
            {ranges.map((r, i) => (
              <div key={i} className="form-grid">
                <label className="field"><span>برچسب</span><input value={r.label} onChange={(e) => setRanges((c) => c.map((x, p) => (p === i ? { ...x, label: e.target.value } : x)))} placeholder="مثلاً Wi-Fi دفتر" /></label>
                <label className="field"><span>IP یا CIDR</span><input dir="ltr" value={r.cidr} aria-invalid={err(`ip${i}`) ? true : undefined} onChange={(e) => setRanges((c) => c.map((x, p) => (p === i ? { ...x, cidr: e.target.value } : x)))} placeholder="192.168.10.0/24" />{fe(`ip${i}`)}</label>
                {ranges.length > 1 && <button type="button" className="btn danger small" onClick={() => setRanges((c) => c.filter((_, p) => p !== i))}>حذف این رنج</button>}
              </div>
            ))}
            <div><button type="button" className="btn ghost" disabled={ranges.length >= 10} onClick={() => setRanges((c) => [...c, { cidr: "", label: "" }])}><Icon name="plus" size={16} /> افزودن رنج</button></div>
            <p className="muted u-copy">نمونه: <span dir="ltr">192.168.10.0/24</span> یعنی همه‌ی دستگاه‌های آن شبکه‌ی داخلی. برای یک نشانی ثابت، فقط خود IP را بنویسید.</p>
          </div>
        </Card>
      )}

      {needsLocation && (
        <div className="grid-2">
          <Card title="محدوده‌های مجاز">
            <div className="stack">
              {fences.map((g, i) => (
                <div key={i} className="card" style={{ borderColor: i === sel ? "var(--accent)" : undefined }}>
                  <div className="form-grid">
                    <label className="field"><span>نام محدوده</span><input value={g.name} aria-invalid={err(`n${i}`) ? true : undefined} onFocus={() => setSel(i)} onChange={(e) => setFence(i, { name: e.target.value })} />{fe(`n${i}`)}</label>
                    <label className="field"><span>شعاع (متر)</span><input type="number" dir="ltr" min={20} max={5000} value={g.radius_meters} onFocus={() => setSel(i)} onChange={(e) => setFence(i, { radius_meters: Number(e.target.value) })} />{fe(`r${i}`)}</label>
                    <label className="field"><span>عرض جغرافیایی</span><input type="number" step="any" dir="ltr" value={g.latitude} onFocus={() => setSel(i)} onChange={(e) => setFence(i, { latitude: e.target.value })} />{fe(`la${i}`)}</label>
                    <label className="field"><span>طول جغرافیایی</span><input type="number" step="any" dir="ltr" value={g.longitude} onFocus={() => setSel(i)} onChange={(e) => setFence(i, { longitude: e.target.value })} />{fe(`lo${i}`)}</label>
                  </div>
                  {fences.length > 1 && <button type="button" className="btn danger small" onClick={() => { setFences((c) => c.filter((_, p) => p !== i)); setSel(0); }}>حذف محدوده</button>}
                </div>
              ))}
              <div><button type="button" className="btn ghost" disabled={fences.length >= 10} onClick={() => { setFences((c) => [...c, { name: "", latitude: "", longitude: "", radius_meters: 100 }]); setSel(fences.length); }}><Icon name="plus" size={16} /> افزودن محدوده</button></div>
              <p className="muted u-copy">موقعیت مرورگر قابل جعل است؛ برای کنترل سخت‌گیرانه، روش IP را هم در نظر بگیرید.</p>
            </div>
          </Card>
          <Card title={`نقشه — ${f?.name || "محدوده"}`}>
            <p className="muted u-copy">روی نقشه کلیک کنید تا مرکز محدوده‌ی انتخاب‌شده تنظیم شود.</p>
            <LocationPickerMap latitude={f?.latitude === "" ? null : Number(f?.latitude)} longitude={f?.longitude === "" ? null : Number(f?.longitude)} radiusMeters={f?.radius_meters ?? 100} onPick={(la, lo) => setFence(sel, { latitude: String(la), longitude: String(lo) })} label="انتخاب مرکز محدوده‌ی حضور" />
          </Card>
        </div>
      )}

      <Card title="آخرین تغییرات سیاست" className="mt">
        {history.length ? <div className="table-wrap"><table><thead><tr><th>زمان</th><th>رویداد</th></tr></thead><tbody>{history.map((h, i) => <tr key={i}><td><time dateTime={h.created_at}>{new Intl.DateTimeFormat("fa-IR-u-ca-persian", { dateStyle: "medium", timeStyle: "short" }).format(new Date(h.created_at))}</time></td><td>سیاست حضور به‌روزرسانی شد</td></tr>)}</tbody></table></div> : <p className="muted">هنوز تغییری ثبت نشده است.</p>}
      </Card>
    </form>
  );
}
