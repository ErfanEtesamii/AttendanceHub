import { notFound, redirect } from "next/navigation";
import { requireUser, serverApiGet } from "../../../../lib/server-auth";

export default async function CompanyAdminLayout({ children, params }: {
  children: React.ReactNode;
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const { access } = await requireUser(`/c/${encodeURIComponent(slug)}/admin`);
  const response = await serverApiGet("/companies", access);
  if (!response?.ok) notFound();
  const companies: Array<{ slug: string; role: string }> = await response.json();
  if (!companies.some((company) => company.slug === slug && ["owner", "admin"].includes(company.role))) {
    const review = await serverApiGet(`/companies/${encodeURIComponent(slug)}/review-status`, access);
    if (review?.ok && (await review.json()).status === "pending_review") {
      redirect(`/dashboard/companies/pending?slug=${encodeURIComponent(slug)}`);
    }
    notFound();
  }
  return children;
}
