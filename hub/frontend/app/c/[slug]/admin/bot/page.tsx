"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { Badge, Card, ErrorState, PageHeader, Skeleton } from "@/components/ui/kit";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/api";
import { useSlug } from "@/lib/use-slug";

type BotStatus = { mode: string; username: string | null; dedicated_configured: boolean };
const TOKEN_RE = /^\d{6,12}:[A-Za-z0-9_-]{30,}$/;

export default function BotPage({ params }: { params: Promise<{ slug: string }> }) {
  const slug = useSlug(params);
  const toast = useToast();
  const base = `/companies/${encodeURIComponent(slug)}`;
  const [status, setStatus] = useState<BotStatus | null>(null);
  const [health, setHealth] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [mode, setMode] = useState("shared");
  const [tokenErr, setTokenErr] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    setFailed(false);
    api<BotStatus>(`${base}/bot`).then((s) => { setStatus(s); setMode(s.mode); }).catch(() => setFailed(true));
    api<{ status: string }>(`${base}/bot/health`).then((h) => setHealth(h.status)).catch(() => setHealth(null));
  }, [base]);
  useEffect(load, [load]);

  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); const f = new FormData(e.currentTarget); const token = String(f.get("dedicated_token") || "");
    if (mode === "dedicated" && token && !TOKEN_RE.test(token)) { setTokenErr("قالب توکن درست نیست؛ مثل 123456789:AAH… (از BotFather کپی کنید)."); return; }
    setTokenErr(""); setBusy(true);
    try { await api(`${base}/bot`, { method: "PUT", json: { mode, username: f.get("username") || null, dedicated_token: token || null } }); toast("تنظیمات بات ثبت شد؛ توکن در مرورگر ذخیره نمی‌شود."); load(); }
    catch (err) { toast((err as Error).message, true); }
    setBusy(false);
  }

  if (failed) return <><PageHeader title="بات تلگرام" /><ErrorState message="دریافت وضعیت بات ناموفق بود." onRetry={load} /></>;
  if (!status) return <><PageHeader title="بات تلگرام" /><Skeleton kind="settings" /></>;
  const ready = status.mode === "dedicated" ? status.dedicated_configured && health !== "broken" : health === "ready";
  const broken = status.mode === "dedicated" && (health === "broken" || !status.dedicated_configured);
  return (
    <>
      <PageHeader title="بات تلگرام" sub="کارمندان از طریق بات یا Mini App تلگرام حضور خود را ثبت می‌کنند." actions={<Badge tone={ready ? "green" : broken ? "red" : "orange"} dot>{ready ? "آماده" : broken ? "نیازمند اقدام" : "راه‌اندازی نشده"}</Badge>} />
      <div className="grid-2">
        <Card title="روش اتصال">
          <form className="form" onSubmit={save}>
            <div className="chips" role="radiogroup" aria-label="روش اتصال">
              {[["shared", "بات مشترک پلتفرم"], ["dedicated", "بات اختصاصی شرکت"]].map(([v, l]) => <button key={v} type="button" role="radio" aria-checked={mode === v} className={`chip${mode === v ? " active" : ""}`} onClick={() => setMode(v)}>{l}</button>)}
            </div>
            <p className="muted u-copy">{mode === "shared" ? "بدون نیاز به ساخت بات؛ بلافاصله فعال است و نام شرکت شما روی همان بات نمایش داده می‌شود." : "بات با نام و نشان خودتان؛ توکن رمزنگاری و ذخیره می‌شود و دیگر نمایش داده نمی‌شود."}</p>
            {mode === "dedicated" && <>
              <label className="field"><span>نام کاربری بات (اختیاری)</span><input name="username" dir="ltr" defaultValue={status.username ?? ""} placeholder="MyCompanyBot" /></label>
              <label className="field"><span>توکن بات</span><input name="dedicated_token" type="password" dir="ltr" autoComplete="off" aria-invalid={tokenErr ? true : undefined} placeholder={status.dedicated_configured ? "برای تغییر، توکن تازه را بنویسید" : "123456789:AAH…"} /><div className={`form-msg${tokenErr ? " err" : ""}`} role={tokenErr ? "alert" : undefined}>{tokenErr}</div></label>
            </>}
            <div className="modal-actions"><button className="btn primary" type="submit" disabled={busy} aria-busy={busy}>ذخیره‌ی امن</button></div>
          </form>
        </Card>
        <Card title="راهنمای ساخت بات اختصاصی">
          <ol className="u-copy" style={{ paddingInlineStart: 20, lineHeight: 2 }}>
            <li>در تلگرام به <b dir="ltr">@BotFather</b> پیام بدهید و <b dir="ltr">/newbot</b> را بفرستید.</li>
            <li>نام و نام کاربری بات را انتخاب کنید (نام کاربری با <span dir="ltr">bot</span> تمام شود).</li>
            <li>توکن نمایش‌داده‌شده را کپی و در فیلد «توکن بات» وارد کنید.</li>
            <li>پس از ذخیره، وضعیت باید «آماده» شود؛ webhook خودکار ثبت می‌شود.</li>
          </ol>
          <p className="muted u-copy">نکته: Mini App تلگرام فقط روی نشانی HTTPS عمومی کار می‌کند؛ روی لوکال بات و ثبت حضور ساده تست می‌شود.</p>
        </Card>
      </div>
    </>
  );
}
