"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AssistantWidget } from "@/components/assistant-widget";
import { Icon } from "@/components/ui/icon";
import { ToastProvider } from "@/components/ui/toast";

// شل پنل — HTML/کلاس‌ها عیناً از public-admin/index.html و core.js موتور (ریل شناور، نوار بالا، جستجو، تم، تراکم).
export type NavItem = { href: string; label: string; icon: string; exact?: boolean; count?: number };
export type NavGroup = { label: string; items: NavItem[] };
type Props = { brandName: string; brandSub: string; groups: NavGroup[]; user: { name: string; role: string }; searchPlaceholder?: string; children: React.ReactNode };

const RAIL_KEY = "adminRail", DENSITY_KEY = "adminDensity";
const safeGet = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const safeSet = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* غیرحیاتی */ } };
const initials = (name: string) => { const p = name.trim().split(/\s+/); return ((p[0]?.[0] ?? "") + (p[1]?.[0] ?? "")).toUpperCase() || "—"; };

export function AppShell({ brandName, brandSub, groups, user, searchPlaceholder = "جستجوی صفحه یا اقدام…", children }: Props) {
  const path = usePathname();
  const router = useRouter();
  const [expanded, setExpanded] = useState(false);
  const [open, setOpen] = useState(false);
  const [compact, setCompact] = useState(false);
  const [dark, setDark] = useState(true);
  const [dateText, setDateText] = useState("");
  const [q, setQ] = useState("");
  const [tip, setTip] = useState<{ text: string; top: number; left: number } | null>(null);
  const mainRef = useRef<HTMLElement>(null);

  useEffect(() => {
    setExpanded(safeGet(RAIL_KEY) === "expanded");
    const d = safeGet(DENSITY_KEY) === "compact"; setCompact(d); document.body.dataset.density = d ? "compact" : "comfortable";
    setDark((document.documentElement.getAttribute("data-theme") ?? (window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark")) === "dark");
    setDateText(new Intl.DateTimeFormat("fa-IR-u-ca-persian", { weekday: "long", year: "numeric", month: "long", day: "numeric" }).format(new Date()));
  }, []);
  useEffect(() => { setOpen(false); mainRef.current?.focus({ preventScroll: true }); }, [path]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); if (e.key === "/" && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)) { e.preventDefault(); document.getElementById("global-search")?.focus(); } };
    window.addEventListener("keydown", onKey); return () => window.removeEventListener("keydown", onKey);
  }, []);

  const isActive = (n: NavItem) => (n.exact ? path === n.href : path === n.href || path.startsWith(n.href + "/"));
  const toggleRail = () => { const v = !expanded; setExpanded(v); safeSet(RAIL_KEY, v ? "expanded" : "rail"); };
  const toggleDensity = () => { const v = !compact; setCompact(v); document.body.dataset.density = v ? "compact" : "comfortable"; safeSet(DENSITY_KEY, v ? "compact" : "comfortable"); };
  const toggleTheme = () => { const next = dark ? "light" : "dark"; document.documentElement.setAttribute("data-theme", next); safeSet("theme", next); setDark(!dark); };
  const logout = async () => { await fetch("/api/v1/auth/logout", { method: "POST", credentials: "same-origin" }).catch(() => undefined); router.replace("/login"); };

  const results = useMemo(() => {
    const t = q.trim();
    if (!t) return [];
    const all = groups.flatMap((g) => g.items.map((i) => ({ ...i, group: g.label })));
    return all.filter((i) => i.label.includes(t) || i.group.includes(t)).slice(0, 8);
  }, [q, groups]);

  const showTip = useCallback((e: React.MouseEvent | React.FocusEvent, text: string) => {
    if (expanded || !window.matchMedia("(min-width: 901px)").matches) return;
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    setTip({ text, top: r.top + r.height / 2, left: r.left - 10 });
  }, [expanded]);

  return (
    <ToastProvider>
      <div id="app-shell" className={`app-shell${expanded ? " rail-expanded" : ""}`}>
        <div id="sidebar-backdrop" className={`sidebar-backdrop${open ? " open" : ""}`} onClick={() => setOpen(false)} />
        <aside className={`sidebar${open ? " open" : ""}`} id="sidebar">
          <div className="brand">
            <div className="brand-mark"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg></div>
            <div className="brand-text"><div className="brand-name">{brandName}</div><div className="brand-sub">{brandSub}</div></div>
          </div>
          <nav className="side-nav" id="side-nav" aria-label="منوی اصلی">
            {groups.map((g) => (
              <div key={g.label} style={{ display: "contents" }}>
                <div className="nav-group">{g.label}</div>
                {g.items.map((n) => (
                  <Link key={n.href} href={n.href} className={`nav-item${isActive(n) ? " active" : ""}`} aria-current={isActive(n) ? "page" : undefined} aria-label={n.label} title={n.label}
                    onMouseEnter={(e) => showTip(e, n.label)} onMouseLeave={() => setTip(null)} onFocus={(e) => showTip(e, n.label)} onBlur={() => setTip(null)}>
                    <Icon name={n.icon} /><span className="nav-label">{n.label}</span>
                    {n.count ? <span className="nav-count">{n.count.toLocaleString("fa-IR")}</span> : null}
                  </Link>
                ))}
              </div>
            ))}
          </nav>
          <div className="sidebar-footer">
            <button id="rail-toggle" className="rail-toggle" type="button" aria-expanded={expanded} aria-label={expanded ? "جمع کردن منو به حالت آیکنی" : "نمایش برچسب‌های منو"} onClick={toggleRail}>
              <svg className="ico-expand" viewBox="0 0 24 24" aria-hidden="true"><path d="M15 18l-6-6 6-6" /></svg>
              <svg className="ico-collapse" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 18l6-6-6-6" /></svg>
              <span className="rail-toggle-label">جمع کردن منو</span>
            </button>
            <div className="me-box">
              <div className="avatar" id="me-avatar">{initials(user.name)}</div>
              <div className="me-text"><div className="me-name">{user.name}</div><div className="me-role">{user.role}</div></div>
            </div>
            <button id="logout-btn" className="icon-btn" title="خروج" aria-label="خروج" onClick={logout}>
              <svg viewBox="0 0 24 24"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9" /></svg>
            </button>
          </div>
        </aside>

        <div className="content">
          <header className="topbar">
            <button id="menu-btn" className="icon-btn menu-btn" type="button" aria-label="منو" aria-controls="sidebar" aria-expanded={open} onClick={() => setOpen(true)}>
              <svg viewBox="0 0 24 24"><path d="M3 6h18M3 12h18M3 18h18" /></svg>
            </button>
            <div className="search-box">
              <svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7" /><path d="M21 21l-4.3-4.3" /></svg>
              <input id="global-search" type="search" placeholder={searchPlaceholder} aria-label={searchPlaceholder} autoComplete="off" value={q} onChange={(e) => setQ(e.target.value)} onBlur={() => setTimeout(() => setQ(""), 150)} />
              {results.length > 0 && (
                <div id="search-results" className="search-results" role="listbox">
                  {results.map((r) => (<Link key={r.href} href={r.href} role="option" aria-selected={false} className="search-item"><Icon name={r.icon} size={16} />{r.label}<small>{r.group}</small></Link>))}
                </div>
              )}
            </div>
            <div className="topbar-date" id="topbar-date">{dateText}</div>
            <button id="theme-btn" className="icon-btn theme-btn" type="button" title="تغییر تم" aria-label="تغییر تم" onClick={toggleTheme}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" /></svg>
            </button>
            <button id="density-btn" className="icon-btn density-btn" type="button" title={compact ? "نمایش راحت" : "نمایش فشرده"} aria-label="تغییر تراکم نمایش" aria-pressed={compact} onClick={toggleDensity}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16" /></svg>
            </button>
            <button id="refresh-btn" className="icon-btn" type="button" title="تازه‌سازی" aria-label="تازه‌سازی" onClick={() => router.refresh()}>
              <svg viewBox="0 0 24 24"><path d="M21 12a9 9 0 1 1-3-6.7L21 8M21 3v5h-5" /></svg>
            </button>
          </header>
          <main className="page" id="page" tabIndex={-1} ref={mainRef}>{children}</main>
        </div>
      </div>
      <AssistantWidget />
      <div id="rail-tip" className={`rail-tip${tip ? " show" : ""}`} role="tooltip" aria-hidden={!tip} style={tip ? { top: tip.top, left: tip.left, transform: "translate(-100%, -50%)" } : undefined}>{tip?.text}</div>
    </ToastProvider>
  );
}
