"use client";

import { FormEvent, useEffect, useState } from "react";

import fa from "../../messages/fa.json";
import en from "../../messages/en.json";

type Company = { name: string; slug: string; timezone: string; status: "active" | "pending_review" | "suspended" };
type Settings = { require_company_review: boolean; max_companies_per_user: number; shared_bot_username: string | null };

export default function PlatformPage() {
  const [companies, setCompanies] = useState<Company[]>([]);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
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

  async function changeStatus(company: Company) {
    const nextStatus = company.status === "active" ? "suspended" : "active";
    const response = await fetch(`/api/v1/platform/companies/${encodeURIComponent(company.slug)}/status`, {
      method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status: nextStatus }),
    });
    if (response.ok) setCompanies((items) => items.map((item) => item.slug === company.slug ? { ...item, status: nextStatus } : item));
    else setError(t.error);
  }

  async function saveSettings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!settings) return;
    const response = await fetch("/api/v1/platform/settings", {
      method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(settings),
    });
    setError(response.ok ? t.saved : t.error);
  }

  return <main className="mx-auto max-w-5xl p-8" dir={locale === "fa" ? "rtl" : "ltr"}>
    <h1 className="text-3xl font-bold">{t.title}</h1>
    <div className="mt-6 grid gap-3 sm:grid-cols-2">
      <label>{t.search}<input className="mt-2 block w-full rounded border p-2" value={search} onChange={(event) => setSearch(event.target.value)} /></label>
      <label>{t.status}<select className="mt-2 block w-full rounded border p-2" value={status} onChange={(event) => setStatus(event.target.value)}>
        <option value="">{t.all}</option><option value="active">{t.active}</option><option value="pending_review">{t.pending_review}</option><option value="suspended">{t.suspended}</option>
      </select></label>
    </div>
    <div className="mt-6 overflow-x-auto rounded border"><table className="w-full text-start"><thead><tr className="border-b"><th className="p-3">{t.company}</th><th>{t.slug}</th><th>{t.status}</th><th></th></tr></thead><tbody>
      {companies.map((company) => <tr className="border-b" key={company.slug}>
        <td className="p-3">{company.name}</td><td dir="ltr">{company.slug}</td><td>{t[company.status]}</td>
        <td><button onClick={() => changeStatus(company)} className="rounded border px-3 py-1">{company.status === "active" ? t.suspend : company.status === "pending_review" ? t.approve : t.activate}</button></td>
      </tr>)}
    </tbody></table>{companies.length === 0 && <p className="p-4">{t.empty}</p>}</div>
    {settings && <form onSubmit={saveSettings} className="mt-8 space-y-4 rounded border p-5">
      <h2 className="text-xl font-semibold">{t.settings}</h2>
      <label className="flex items-center gap-2"><input type="checkbox" checked={settings.require_company_review} onChange={(event) => setSettings({ ...settings, require_company_review: event.target.checked })} />{t.requireReview}</label>
      <label className="block">{t.maxCompanies}<input type="number" min="1" max="100" value={settings.max_companies_per_user} onChange={(event) => setSettings({ ...settings, max_companies_per_user: Number(event.target.value) })} className="mt-2 block w-full rounded border p-2" /></label>
      <label className="block">{t.sharedBot}<input dir="ltr" value={settings.shared_bot_username ?? ""} onChange={(event) => setSettings({ ...settings, shared_bot_username: event.target.value })} className="mt-2 block w-full rounded border p-2" /></label>
      <button className="rounded bg-[var(--primary)] px-4 py-2 text-white">{t.save}</button>
    </form>}
    {error && <p role="status" className="mt-4" aria-live="polite">{error}</p>}
  </main>;
}
