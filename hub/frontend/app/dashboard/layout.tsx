import { AppShell, type NavGroup } from "@/components/shell/app-shell";
import { requireUser } from "../../lib/server-auth";

const GROUPS: NavGroup[] = [
  { label: "نمای کلی", items: [{ href: "/dashboard", label: "داشبورد", icon: "dashboard", exact: true }, { href: "/dashboard/companies/new", label: "ثبت شرکت", icon: "plus" }] },
  { label: "حساب من", items: [
    { href: "/dashboard/invitations", label: "دعوت‌ها", icon: "mail" },
    { href: "/dashboard/profile", label: "پروفایل", icon: "user" },
    { href: "/dashboard/settings", label: "تنظیمات", icon: "settings" },
  ] },
];

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser("/dashboard");
  return <AppShell brandName="AttendHub" brandSub="درگاه شرکت‌ها" groups={GROUPS} user={{ name: user.name ?? "", role: "حساب کاربری" }}>{children}</AppShell>;
}
