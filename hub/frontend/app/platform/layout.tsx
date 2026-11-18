import { notFound } from "next/navigation";
import { AppShell, type NavGroup } from "@/components/shell/app-shell";
import { requireUser, serverApiGet } from "../../lib/server-auth";

const GROUPS: NavGroup[] = [
  { label: "مالک سیستم", items: [{ href: "/platform", label: "نمای کلی", icon: "dashboard", exact: true }, { href: "/platform/companies", label: "شرکت‌ها", icon: "leave" }, { href: "/platform/settings", label: "تنظیمات پلتفرم", icon: "settings" }] },
  { label: "حساب من", items: [{ href: "/dashboard", label: "شرکت‌های من", icon: "employees" }] },
];

export default async function PlatformLayout({ children }: { children: React.ReactNode }) {
  const { access, name } = await requireUser("/platform");
  const response = await serverApiGet("/platform/settings", access);
  if (!response?.ok) notFound();
  return <AppShell brandName="AttendHub" brandSub="پنل مالک سیستم" groups={GROUPS} user={{ name: name ?? "", role: "مالک سیستم" }}>{children}</AppShell>;
}
