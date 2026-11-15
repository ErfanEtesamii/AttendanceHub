"use client";
import { useState } from "react";

const METHODS = [
  { id: "ip", label: "از شبکه‌ی شرکت", title: "فقط وقتی به Wi‑Fi شرکت وصل‌اند", body: "آدرس IP عمومی دفتر را یک بار ثبت می‌کنید. ورود و خروج فقط از همان شبکه پذیرفته می‌شود و لازم نیست کارمند مجوز موقعیت بدهد.", points: ["چند رنج IP برای شعبه‌ها", "بدون نیاز به GPS", "مناسب دفترهای ثابت"], hint: "اگر سرور یا شبکه‌ی شما IP عمومی ثابت ندارد، این روش مناسب نیست." },
  { id: "loc", label: "با موقعیت مکانی", title: "فقط وقتی داخل محدوده‌ی دفتر هستند", body: "نقطه‌ی دفتر را روی نقشه می‌گذارید و شعاع را تعیین می‌کنید. هنگام ثبت، دقت و تازگی موقعیت بررسی می‌شود و موقعیت‌های مشکوک رد می‌شوند.", points: ["چند محدوده برای شعبه‌ها", "بررسی دقت و تازگی GPS", "مناسب تیم‌های سیار و چندشعبه‌ای"], hint: "GPS کاملاً غیرقابل‌جعل نیست؛ ریسک تقلب را کم می‌کند، حذف نمی‌کند." },
] as const;

export function MethodTabs() {
  const [id, setId] = useState<(typeof METHODS)[number]["id"]>("ip");
  const m = METHODS.find((x) => x.id === id)!;
  return (
    <div className="lp-method">
      <div role="tablist" aria-label="روش ثبت حضور" className="lp-seg-tabs">
        {METHODS.map((x) => (
          <button key={x.id} id={`m-${x.id}`} role="tab" type="button" aria-selected={id === x.id} aria-controls="m-panel" tabIndex={id === x.id ? 0 : -1}
            onClick={() => setId(x.id)} onKeyDown={(e) => { if (e.key === "ArrowLeft" || e.key === "ArrowRight") { const n = METHODS.find((y) => y.id !== id)!; setId(n.id); document.getElementById(`m-${n.id}`)?.focus(); } }}>{x.label}</button>
        ))}
      </div>
      <div id="m-panel" role="tabpanel" aria-labelledby={`m-${id}`} className="lp-method-body" key={id}>
        <div>
          <h3>{m.title}</h3>
          <p>{m.body}</p>
          <ul>{m.points.map((p) => <li key={p}>{p}</li>)}</ul>
          <p className="lp-hint">{m.hint}</p>
        </div>
        <div className="lp-method-art" aria-hidden="true">
          {id === "ip" ? (
            <svg viewBox="0 0 320 220">
              <rect x="20" y="30" width="280" height="160" rx="18" className="a-bg" />
              <path d="M110 120a50 50 0 0 1 100 0M128 132a32 32 0 0 1 64 0M146 144a14 14 0 0 1 28 0" className="a-wifi" />
              <circle cx="160" cy="156" r="5" className="a-dot" />
              <rect x="168" y="52" width="124" height="30" rx="15" className="a-chip" /><text x="230" y="72" textAnchor="middle" className="a-txt">203.0.113.0/24</text>
              <rect x="34" y="150" width="84" height="26" rx="13" className="a-ok" /><text x="76" y="167" textAnchor="middle" className="a-txt2">ثبت شد ✓</text>
            </svg>
          ) : (
            <svg viewBox="0 0 320 220">
              <rect x="20" y="30" width="280" height="160" rx="18" className="a-bg" />
              <path d="M20 120h280M20 78h280M20 160h280M80 30v160M160 30v160M240 30v160" className="a-grid" />
              <circle cx="160" cy="110" r="62" className="a-fence" />
              <circle cx="160" cy="110" r="6" className="a-dot" />
              <path d="M160 82a14 14 0 0 1 14 14c0 11-14 24-14 24s-14-13-14-24a14 14 0 0 1 14-14z" className="a-pin" />
              <circle cx="160" cy="96" r="5" className="a-pinhole" />
              <circle cx="222" cy="150" r="6" className="a-out" /><text x="238" y="154" className="a-txt3">خارج از محدوده: رد می‌شود</text>
            </svg>
          )}
        </div>
      </div>
    </div>
  );
}
