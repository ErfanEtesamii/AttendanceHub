import { notFound } from "next/navigation";
import { AppShell, type NavGroup } from "@/components/shell/app-shell";
import { requireUser, serverApiGet } from "../../lib/server-auth";

const GROUPS: NavGroup[] = [{ label: "پلتفرم", items: [{ href: "/platform", label: "شرکت‌ها و تنظیمات", icon: "system", exact: true }, { href: "/dashboard", label: "بازگشت به داشبورد", icon: "out" }] }];

export default async function PlatformLayout({ children }: { children: React.ReactNode }) {
  const { access, name } = await requireUser("/platform");
  const response = await serverApiGet("/platform/settings", access);
  if (!response?.ok) notFound();
  return <AppShell brandName="AttendHub" brandSub="مدیریت پلتفرم" groups={GROUPS} user={{ name: name ?? "", role: "ادمین پلتفرم" }}>{children}</AppShell>;
}
