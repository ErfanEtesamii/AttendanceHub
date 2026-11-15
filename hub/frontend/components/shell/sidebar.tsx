"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";

const items = [
  { href: "/dashboard", label: "داشبورد", icon: "▦" },
  { href: "/dashboard/companies/new", label: "ثبت شرکت", icon: "＋" },
  { href: "/dashboard/invitations", label: "دعوت‌ها", icon: "✉" },
  { href: "/dashboard/profile", label: "پروفایل", icon: "☺" },
  { href: "/dashboard/settings", label: "تنظیمات", icon: "⚙" },
];

export function Sidebar({ name }: { name: string }) {
  const path = usePathname();
  const router = useRouter();
  const active = (href: string) => (href === "/dashboard" ? path === href : path.startsWith(href));
  async function logout() {
    await fetch("/api/v1/auth/logout", { method: "POST", credentials: "same-origin" }).catch(() => undefined);
    router.replace("/login");
  }
  return (
    <aside className="shell-rail" aria-label="منوی اصلی">
      <Link href="/" className="shell-brand">Attend<span>Hub</span></Link>
      <nav className="shell-nav">
        {items.map((i) => (
          <Link key={i.href} href={i.href} aria-current={active(i.href) ? "page" : undefined} className={active(i.href) ? "active" : undefined}>
            <span aria-hidden="true">{i.icon}</span><b>{i.label}</b>
          </Link>
        ))}
      </nav>
      <div className="shell-user"><span title={name}>{name}</span><button type="button" onClick={logout}>خروج</button></div>
    </aside>
  );
}
