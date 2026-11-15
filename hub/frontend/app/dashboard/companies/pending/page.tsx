"use client";

import Link from "next/link";
import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { Card, EmptyState, PageHeader } from "@/components/ui/kit";
import fa from "../../../../messages/fa.json";

function Body() {
  const slug = useSearchParams().get("slug");
  return (
    <>
      <PageHeader title={fa.companyWizard.pending} />
      <Card>
        <EmptyState icon="clock" message={fa.companyWizard.pending} hint={slug ?? undefined} action={<Link href="/dashboard" className="btn primary">{fa.common.dashboard}</Link>} />
      </Card>
    </>
  );
}
export default function PendingCompanyPage() { return <Suspense><Body /></Suspense>; }
