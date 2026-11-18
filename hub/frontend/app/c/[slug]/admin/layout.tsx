import { notFound, redirect } from "next/navigation";
import { AppShell, type NavGroup } from "@/components/shell/app-shell";
import { requireUser, serverApiGet } from "../../../../lib/server-auth";

export default async function CompanyAdminLayout({ children, params }: {
  children: React.ReactNode;
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const { access, name } = await requireUser(`/c/${encodeURIComponent(slug)}/admin`);
  const response = await serverApiGet("/companies", access);
  if (!response?.ok) notFound();
  const companies: Array<{ slug: string; role: string; name?: string }> = await response.json();
  let mine: { slug: string; role: string; name?: string } | undefined = companies.find((company) => company.slug === slug && ["owner", "admin"].includes(company.role));
  // مالک سیستم: در هر شرکتی (حتی بدون عضویت) نقش مالک را دارد؛ سرور همین را تأیید می‌کند.
  let asPlatform = false;
  if (!mine) {
    const detail = await serverApiGet(`/platform/companies/${encodeURIComponent(slug)}`, access);
    if (detail?.ok) { const d = await detail.json(); mine = { slug, role: "platform", name: d.name }; asPlatform = true; }
  }
  if (!mine) {
    const review = await serverApiGet(`/companies/${encodeURIComponent(slug)}/review-status`, access);
    if (review?.ok && (await review.json()).status === "pending_review") {
      redirect(`/dashboard/companies/pending?slug=${encodeURIComponent(slug)}`);
    }
    notFound();
  }
  const b = `/c/${encodeURIComponent(slug)}/admin`;
  const groups: NavGroup[] = [
    ...(asPlatform ? [{ label: "مالک سیستم", items: [{ href: `/platform/companies/${encodeURIComponent(slug)}`, label: "بازگشت به پنل مالک سیستم", icon: "system" }] }] : []),
    { label: "نمای کلی", items: [{ href: b, label: "نمای کلی شرکت", icon: "dashboard", exact: true }, { href: `${b}/attendance`, label: "حضور و غیاب", icon: "attendance" }] },
    { label: "اعضا", items: [{ href: `${b}/members`, label: "اعضا", icon: "employees" }, { href: `${b}/invitations`, label: "دعوت‌ها", icon: "mail" }, { href: `${b}/import`, label: "ایمپورت کارمندان", icon: "inbox" }] },
    { label: "حضور", items: [{ href: `${b}/attendance-policy`, label: "سیاست حضور", icon: "clock" }, { href: `${b}/bot`, label: "بات تلگرام", icon: "broadcast" }] },
    { label: "مدیریت", items: [{ href: `${b}/company`, label: "اطلاعات شرکت", icon: "leave" }, { href: `${b}/plan`, label: "پلن و ارتقا", icon: "wallet" }, { href: `${b}/settings`, label: "تنظیمات", icon: "settings" }, { href: `${b}/audit`, label: "گزارش رویدادها", icon: "audit" }, { href: "/dashboard", label: "بازگشت به داشبورد", icon: "out" }] },
  ];
  return <AppShell brandName={mine.name ?? slug} brandSub={asPlatform ? "نمای مالک سیستم" : "پنل مدیریت شرکت"} groups={groups} user={{ name: name ?? "", role: asPlatform ? "مالک سیستم" : mine.role === "owner" ? "مالک" : "مدیر" }}>{children}</AppShell>;
}
