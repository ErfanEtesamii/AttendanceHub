// تابلوی «امروز» در هیرو: هر ردیف یک کارمند؛ محور افقی ساعت ۸ تا ۱۸ است (راست به چپ، مثل جهت خواندن).
// فقط CSS؛ یک بار هنگام بارگذاری نوارها رسم می‌شوند.
type Seg = { from: number; to: number; kind: "in" | "remote" | "late" | "break" | "leave" };
const START = 8, END = 18, NOW = 11.5;
const rows: { name: string; note: string; segs: Seg[] }[] = [
  { name: "علی رضایی", note: "۰۸:۵۲", segs: [{ from: 8.87, to: NOW, kind: "in" }] },
  { name: "نیما صادقی", note: "استراحت", segs: [{ from: 8.67, to: 10.5, kind: "in" }, { from: 10.5, to: 10.83, kind: "break" }, { from: 10.83, to: NOW, kind: "in" }] },
  { name: "سارا محمدی", note: "دورکاری", segs: [{ from: 9, to: NOW, kind: "remote" }] },
  { name: "رضا احمدی", note: "۱۲ دقیقه تأخیر", segs: [{ from: 9.2, to: NOW, kind: "late" }] },
  { name: "مریم کریمی", note: "مرخصی", segs: [{ from: START, to: END, kind: "leave" }] },
];
const pct = (h: number) => ((h - START) / (END - START)) * 100;
const hours = [8, 10, 12, 14, 16, 18];
const fa = (n: number) => n.toLocaleString("fa-IR");

export function HeroBoard() {
  return (
    <figure className="lp-board" aria-label="نمونه‌ی نمایشی: تابلوی حضور امروز">
      <div className="lp-board-head">
        <b>امروز، چهارشنبه</b>
        <span className="lp-live"><i aria-hidden="true" />زنده</span>
      </div>
      <div className="lp-axis" aria-hidden="true">{hours.map((h) => <span key={h} style={{ insetInlineStart: `${pct(h)}%` }}>{fa(h)}</span>)}</div>
      <div className="lp-rows">
        {rows.map((r, i) => (
          <div className="lp-row" key={r.name}>
            <div className="lp-who"><b>{r.name}</b><small>{r.note}</small></div>
            <div className="lp-track">
              {r.segs.map((s, j) => (
                <span key={j} className={`lp-seg ${s.kind}`} style={{ insetInlineStart: `${pct(s.from)}%`, width: `${pct(s.to) - pct(s.from)}%`, animationDelay: `${0.35 + i * 0.12}s` }} />
              ))}
            </div>
          </div>
        ))}
        <span className="lp-now" style={{ insetInlineStart: `calc(var(--who) + (100% - var(--who)) * ${pct(NOW) / 100})` }}><em>اکنون ۱۱:۳۰</em></span>
      </div>
      <div className="lp-legend" aria-hidden="true"><span className="in">حاضر</span><span className="remote">دورکاری</span><span className="late">تأخیر</span><span className="break">استراحت</span><span className="leave">مرخصی</span></div>
      <div className="lp-toast" role="note">
        <span className="lp-toast-ico" aria-hidden="true">✓</span>
        <div><b>ورود ثبت شد</b><small>۰۸:۵۲ · از شبکه‌ی شرکت · بدون نصب اپ</small></div>
      </div>
    </figure>
  );
}
