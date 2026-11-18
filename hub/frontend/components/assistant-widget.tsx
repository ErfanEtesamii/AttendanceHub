"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { Icon } from "@/components/ui/icon";

type Source = { id: string; title: string; path: string; href: string | null; where: "hub" | "panel" };
type Msg = { from: "me" | "bot"; text: string; sources?: Source[] };
const STARTERS = ["چطور کارمند اضافه کنم؟", "بات را چطور وصل کنم؟", "چطور وارد پنل حضور و غیاب شوم؟", "پلن را چطور ارتقا بدهم؟"];

// دکمه‌ی شناور «راهنما»: فقط راهنمای محصول؛ به داده‌ی کارمندان/حضور دسترسی ندارد. slug از آدرس صفحه خوانده می‌شود.
export function AssistantWidget() {
  const pathname = usePathname();
  const slug = /^\/c\/([^/]+)/.exec(pathname)?.[1];
  const [open, setOpen] = useState(false);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const last = useRef<string>("");
  const inputRef = useRef<HTMLInputElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  useEffect(() => { if (open) inputRef.current?.focus(); }, [open]);
  useEffect(() => { bodyRef.current?.scrollTo({ top: bodyRef.current.scrollHeight }); }, [msgs, busy]);
  useEffect(() => { if (!open) return; const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); }; window.addEventListener("keydown", onKey); return () => window.removeEventListener("keydown", onKey); }, [open]);

  async function ask(text: string) {
    const question = text.trim();
    if (question.length < 2 || busy) return;
    last.current = question; setFailed(false); setBusy(true); setQ("");
    setMsgs((m) => [...m, { from: "me", text: question }]);
    try {
      const r = await fetch("/api/v1/assistant/ask", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ question: question.slice(0, 300), slug }) });
      if (r.status === 429) { setMsgs((m) => [...m, { from: "bot", text: "سؤال‌ها زیاد شد؛ یک دقیقه صبر کنید و دوباره بپرسید." }]); return; }
      if (!r.ok) throw new Error();
      const b = await r.json();
      setMsgs((m) => [...m, { from: "bot", text: b.answer, sources: b.sources }]);
    } catch { setFailed(true); } finally { setBusy(false); }
  }
  const submit = (e: FormEvent) => { e.preventDefault(); ask(q); };

  return (
    <>
      <button type="button" className="assist-fab" aria-label="راهنمای هوشمند" aria-expanded={open} aria-controls="assist-panel" onClick={() => setOpen(!open)}><Icon name="help" size={22} /><span>راهنما</span></button>
      {open && (
        <section id="assist-panel" className="assist-panel" role="dialog" aria-label="راهنمای هوشمند AttendHub">
          <header><b>راهنمای AttendHub</b><button type="button" className="icon-btn" aria-label="بستن راهنما" onClick={() => setOpen(false)}>✕</button></header>
          <div className="assist-body" ref={bodyRef} aria-live="polite">
            {msgs.length === 0 && (
              <div><p className="muted">هر بخش کجاست و چطور انجام می‌شود؟ بپرسید؛ پاسخ از راهنمای محصول است (به اطلاعات کارمندان دسترسی ندارم).</p>
                <div className="chips">{STARTERS.map((s) => <button key={s} type="button" className="chip" onClick={() => ask(s)}>{s}</button>)}</div></div>
            )}
            {msgs.map((m, i) => (
              <div key={i} className={`assist-msg ${m.from}`}>
                <div style={{ whiteSpace: "pre-wrap" }}>{m.text}</div>
                {m.sources && m.sources.length > 0 && <div className="assist-src">{m.sources.map((s) => s.href ? <Link key={s.id} href={s.href} onClick={() => setOpen(false)}>{s.where === "panel" ? "باز کردن" : "رفتن به"} «{s.title}»</Link> : <span key={s.id}>{s.title}</span>)}</div>}
              </div>
            ))}
            {busy && <div className="assist-msg bot" role="status">در حال جست‌وجو…</div>}
            {failed && <div className="assist-msg bot" role="alert">پاسخ دریافت نشد. <button type="button" className="btn ghost small" onClick={() => ask(last.current)}>تلاش دوباره</button></div>}
          </div>
          <form onSubmit={submit} className="assist-form">
            <input ref={inputRef} value={q} onChange={(e) => setQ(e.target.value)} maxLength={300} placeholder="مثلاً: چطور کارمند اضافه کنم؟" aria-label="سؤال شما" />
            <button className="btn primary" type="submit" disabled={busy || q.trim().length < 2}>بپرس</button>
          </form>
        </section>
      )}
    </>
  );
}
