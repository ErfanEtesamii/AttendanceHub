import Link from "next/link";
import { Icon } from "./icon";

// کامپوننت‌های پایه — خروجی HTML/کلاس‌ها عیناً مثل views-*.js و states.js موتور.
export function PageHeader({ title, sub, actions }: { title: React.ReactNode; sub?: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <div className="view-header">
      <div><h2>{title}</h2>{sub ? <div className="sub">{sub}</div> : null}</div>
      {actions ? <div className="header-actions">{actions}</div> : null}
    </div>
  );
}

export function Card({ title, flush, primary, children, className = "" }: { title?: React.ReactNode; flush?: boolean; primary?: boolean; children: React.ReactNode; className?: string }) {
  return <div className={`card${flush ? " flush" : ""}${primary ? " card--primary" : ""} ${className}`.trim()}>{title ? <h3>{title}</h3> : null}{children}</div>;
}

export type Tone = "green" | "orange" | "red" | "purple" | "blue" | "gray";
export function Stat({ icon, tone = "purple", value, label, hint, href }: { icon: string; tone?: Tone; value: React.ReactNode; label: string; hint?: string; href?: string }) {
  const body = <><div className={`stat-icon g-${tone}`}><Icon name={icon} /></div><div className="stat-value">{value}</div><div className="stat-label">{label}</div>{hint ? <div className="stat-hint">{hint}</div> : null}</>;
  return href ? <Link href={href} className="stat" style={{ textDecoration: "none", color: "inherit" }}>{body}</Link> : <div className="stat">{body}</div>;
}

export function Badge({ tone, dot, children }: { tone?: "green" | "orange" | "red" | "purple" | "blue"; dot?: boolean; children: React.ReactNode }) {
  return <span className={`badge${tone ? ` ${tone}` : ""}${dot ? " dot" : ""}`}>{children}</span>;
}

export function EmptyState({ icon = "inbox", message, hint, action }: { icon?: string; message: string; hint?: string; action?: React.ReactNode }) {
  return <div className="card"><div className="empty"><Icon name={icon} />{message}{hint ? <small className="empty-hint">{hint}</small> : null}{action ? <div className="mt">{action}</div> : null}</div></div>;
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return <div className="card"><div className="empty" role="alert"><Icon name="alert" />{message}{onRetry ? <div className="mt"><button type="button" className="btn ghost" onClick={onRetry}>تلاش دوباره</button></div> : null}</div></div>;
}

const Bar = ({ cls = "" }: { cls?: string }) => <span className={`sk-line ${cls}`} />;
export function Skeleton({ kind = "page", rows = 6, label = "در حال بارگذاری…" }: { kind?: "page" | "table" | "cards" | "list" | "settings"; rows?: number; label?: string }) {
  const tableRows = Array.from({ length: Math.min(12, rows) }, (_, i) => <div key={i} className="sk-row"><Bar cls="w30" /><Bar cls="w20" /><Bar cls="w20" /><Bar cls="w15" /></div>);
  const cards = Array.from({ length: 4 }, (_, i) => <div key={i} className="sk-card"><Bar cls="w50" /><Bar cls="w30 tall" /></div>);
  let body: React.ReactNode;
  if (kind === "table") body = <div className="sk-box">{tableRows}</div>;
  else if (kind === "cards") body = <div className="sk-grid">{cards}</div>;
  else if (kind === "list") body = Array.from({ length: Math.min(rows, 5) }, (_, i) => <div key={i} className="sk-box"><Bar cls="w60" /><Bar cls="w40" /></div>);
  else if (kind === "settings") body = <div className="sk-box">{Array.from({ length: 5 }, (_, i) => <div key={i} className="sk-field"><Bar cls="w40" /><Bar cls="w100 tall" /></div>)}</div>;
  else body = <><Bar cls="w25 tall" /><div className="sk-grid">{cards}</div><div className="sk-box">{tableRows}</div></>;
  return <div className="skeleton" role="status" aria-busy="true" aria-live="polite"><span className="sr-only">{label}</span><div aria-hidden="true">{body}</div></div>;
}
