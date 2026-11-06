"use client";

import { useSearchParams } from "next/navigation";
import Link from "next/link";

import fa from "../../../../messages/fa.json";

export default function PendingCompanyPage() {
  const slug = useSearchParams().get("slug");
  return <main className="mx-auto max-w-lg p-8">
    <h1 className="text-2xl font-bold">{fa.companyWizard.pending}</h1>
    {slug && <p dir="ltr" className="mt-3">{slug}</p>}
    <Link href="/dashboard" className="mt-6 inline-block rounded border px-4 py-2">{fa.common.dashboard}</Link>
  </main>;
}
