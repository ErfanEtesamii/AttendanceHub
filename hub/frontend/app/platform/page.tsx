"use client";

import { FormEvent, useEffect, useState } from "react";
import { Badge, Card, EmptyState, PageHeader } from "@/components/ui/kit";
import { ConfirmDialog } from "@/components/ui/modal";
import { useToast } from "@/components/ui/toast";

import fa from "../../messages/fa.json";
import en from "../../messages/en.json";

type Plan = "free" | "team" | "business";
type Company = { name: string; slug: string; timezone: string; status: "active" | "pending_review" | "suspended"; plan: Plan };
const PLAN_LABEL: Record<"fa" | "en", Record<Plan, string>> = { fa: { free: "رایگان", team: "تیم", business: "سازمانی" }, en: { free: "Free", team: "Team", business: "Business" } };
type PlanRequest = { slug: string; name: string; current: Plan; requested: Plan; at: string };
type Settings = { require_company_review: boolean; max_companies_per_user: number; shared_bot_username: string | null };

export default function PlatformPage() {
  const [companies, setCompanies] = useState<Company[]>([]);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [requests, setRequests] = useState<PlanRequest[]>([]);
  const toast = useToast();
  const [pending, setPending] = useState<{ company: Company; next: "active" | "suspended" } | null>(null);
  const [locale] = useState<"fa" | "en">(() => typeof document !== "undefined" && document.documentElement.lang === "en" ? "en" : "fa");
  const t = locale === "en" ? en.platform : fa.platform;

  useEffect(() => {
    const timer = setTimeout(() => {
      const query = new URLSearchParams();
      if (search) query.set("search", search);
      if (status) query.set("status", status);
      fetch(`/api/v1/platform/companies?${query}`)
        .then((response) => response.ok ? response.json() : Promise.reject())
        .then(setCompanies)
        .catch(() => setError(t.error));
    }, 250);
    return () => clearTimeout(timer);
  }, [search, status, t.error]);

  useEffect(() => {
    fetch("/api/v1/platform/settings")
      .then((response) => response.ok ? response.json() : Promise.reject())
      .then(setSettings)
      .catch(() => setError(t.error));
  }, [t.error]);

  useEffect(() => { fetch("/api/v1/platform/plan-requests").then((r) => (r.ok ? r.json() : [])).then(setRequests).catch(() => undefined); }, [companies]);

  async function changeStatus(company: Company, nextStatus: "active" | "suspended") {
    const response = await fetch(`/api/v1/platform/companies/${encodeURIComponent(company.slug)}/status`, {
      method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status: nextStatus }),
    });
    if (response.ok) { setCompanies((items) => items.map((item) => item.slug === company.slug ? { ...item, status: nextStatus } : item)); toast(t.saved); }
    else toast(t.error, true);
    setPending(null);
  }

  async function changePlan(company: Company, plan: Plan) {
    const response = await fetch(`/api/v1/platform/companies/${encodeURIComponent(company.slug)}/plan`, {
      method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ plan }),
    });
    if (response.ok) { setCompanies((items) => items.map((item) => item.slug === company.slug ? { ...item, plan } : item)); setRequests((r) => r.filter((x) => x.slug !== company.slug)); toast(t.saved); }
    else toast(response.status === 409 ? (locale === "fa" ? "مصرف فعلی شرکت از سقف پلن مقصد بیشتر است." : "Current usage exceeds the target plan.") : t.error, true);
  }

  async function saveSettings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!settings) return;
    const response = await fetch("/api/v1/platform/settings", {
      method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(settings),
    });
    if (response.ok) toast(t.saved); else toast(t.error, true);
  }

  const tone = { active: "green", pending_review: "orange", suspended: "red" } as const;
  return (
    <div dir={locale === "fa" ? "rtl" : "ltr"}>
      <PageHeader title={t.title} sub={`${companies.length.toLocaleString("fa-IR")} ${t.company}`} />
      {error && <div className="form-msg err" role="alert">{error}</div>}
      <Card>
        <div className="form-grid">
          <label className="field"><span>{t.search}</span><input value={search} onChange={(e) => setSearch(e.target.value)} /></label>
          <label className="field"><span>{t.status}</span><select value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">{t.all}</option><option value="active">{t.active}</option><option value="pending_review">{t.pending_review}</option><option value="suspended">{t.suspended}</option></select></label>
        </div>
      </Card>
      {requests.length > 0 && (
        <Card title={`درخواست‌های ارتقا (${requests.length.toLocaleString("fa-IR")})`} flush>
          <div className="table-wrap"><table><thead><tr><th>{t.company}</th><th>پلن فعلی</th><th>پلن درخواستی</th><th></th></tr></thead>
            <tbody>{requests.map((r) => { const c = companies.find((x) => x.slug === r.slug) ?? { name: r.name, slug: r.slug, timezone: "", status: "active" as const, plan: r.current }; return (
              <tr key={r.slug}><td>{r.name} <span dir="ltr" className="muted">({r.slug})</span></td><td>{PLAN_LABEL[locale][r.current]}</td><td><Badge tone="purple">{PLAN_LABEL[locale][r.requested]}</Badge></td>
                <td><button type="button" className="btn primary" onClick={() => changePlan(c, r.requested)}>تأیید و اعمال</button></td></tr>); })}</tbody></table></div>
        </Card>
      )}
      {companies.length === 0 ? <EmptyState icon="inbox" message={t.empty} /> : (
        <Card flush>
          <div className="table-wrap"><table>
            <thead><tr><th>{t.company}</th><th>{t.slug}</th><th>{t.status}</th><th>{locale === "fa" ? "پلن" : "Plan"}</th><th></th></tr></thead>
            <tbody>{companies.map((c) => (
              <tr key={c.slug}>
                <td>{c.name}</td><td dir="ltr">{c.slug}</td>
                <td><Badge tone={tone[c.status]} dot>{t[c.status]}</Badge></td>
                <td><select aria-label={locale === "fa" ? "پلن" : "Plan"} value={c.plan} onChange={(e) => changePlan(c, e.target.value as Plan)}>{(Object.keys(PLAN_LABEL[locale]) as Plan[]).map((p) => <option key={p} value={p}>{PLAN_LABEL[locale][p]}</option>)}</select></td>
                <td>{c.status === "active"
                  ? <button type="button" className="btn danger" onClick={() => setPending({ company: c, next: "suspended" })}>{t.suspend}</button>
                  : <button type="button" className="btn primary" onClick={() => c.status === "pending_review" ? changeStatus(c, "active") : setPending({ company: c, next: "active" })}>{c.status === "pending_review" ? t.approve : t.activate}</button>}</td>
              </tr>))}</tbody></table></div>
        </Card>
      )}
      {settings && (
        <Card title={t.settings}>
          <form className="form" onSubmit={saveSettings}>
            <label className="field"><span><input type="checkbox" checked={settings.require_company_review} onChange={(e) => setSettings({ ...settings, require_company_review: e.target.checked })} /> {t.requireReview}</span></label>
            <div className="form-grid">
              <label className="field"><span>{t.maxCompanies}</span><input type="number" min={1} max={100} value={settings.max_companies_per_user} onChange={(e) => setSettings({ ...settings, max_companies_per_user: Number(e.target.value) })} /></label>
              <label className="field"><span>{t.sharedBot}</span><input dir="ltr" value={settings.shared_bot_username ?? ""} onChange={(e) => setSettings({ ...settings, shared_bot_username: e.target.value })} /></label>
            </div>
            <div className="modal-actions"><button className="btn primary" type="submit">{t.save}</button></div>
          </form>
        </Card>
      )}
      {pending && <ConfirmDialog title={pending.next === "suspended" ? t.suspend : t.activate} message={`${pending.company.name} (${pending.company.slug})`} danger={pending.next === "suspended"} confirmText={pending.next === "suspended" ? t.suspend : t.activate} onConfirm={() => changeStatus(pending.company, pending.next)} onClose={() => setPending(null)} />}
    </div>
  );
}
