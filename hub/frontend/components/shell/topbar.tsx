import Link from "next/link";

// نوار بالای صفحات مدیریت شرکت/پلتفرم (هم‌خانواده‌ی ریل داشبورد و هدر پنل موتور)
export function Topbar({ title, crumbs = [] }: { title: string; crumbs?: Array<{ href: string; label: string }> }) {
  return (
    <>
      <header className="topbar">
        <Link href="/dashboard" className="shell-brand">Attend<span>Hub</span></Link>
        <nav className="topbar-crumbs" aria-label="مسیر">
          <Link href="/dashboard">داشبورد</Link>
          {crumbs.map((c) => <Link key={c.href} href={c.href}>{c.label}</Link>)}
          <b aria-current="page">{title}</b>
        </nav>
      </header>
    </>
  );
}
