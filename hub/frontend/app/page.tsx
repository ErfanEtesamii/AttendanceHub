import Link from "next/link";
import { brand } from "@/config/brand";
import "./landing.css";

// ارقام پلن‌ها باید با hub/backend/app/plans.py یکی بماند.
const plans = [
  { name: "رایگان", members: 10, ranges: 1, fences: 1, featured: false },
  { name: "تیم", members: 50, ranges: 5, fences: 5, featured: true },
  { name: "سازمانی", members: 500, ranges: 20, fences: 50, featured: false },
];

const features = [
  { t: "حضور با IP یا موقعیت", d: "فقط از شبکه‌ی شرکت، فقط داخل محدوده‌ی جغرافیایی، یا ترکیب هر دو؛ با بررسی دقت و تازگی موقعیت." },
  { t: "بات و Mini App تلگرام", d: "کارمندان ورود، خروج، استراحت و دورکاری را مستقیم از تلگرام ثبت می‌کنند؛ بدون نصب اپ." },
  { t: "چندشرکتی و ایزوله", d: "هر شرکت پایگاه‌داده‌ی جداگانه دارد؛ داده‌ی یک شرکت هیچ‌گاه به شرکت دیگر نمی‌رسد." },
  { t: "تقویم و مرخصی فارسی", d: "تقویم شمسی، تعطیلات، مرخصی، مأموریت و اضافه‌کاری با گردش تأیید." },
  { t: "ورود کارمندان با CSV", d: "فایل را بارگذاری کنید، پیش‌نمایش خطاها را ببینید و دعوت‌نامه‌ها را یک‌جا بفرستید." },
  { t: "گزارش و ردپای تغییرات", d: "گزارش ماهانه، تسک‌های روزانه و audit کامل هر تغییر حساس." },
];

const steps = [
  { t: "حساب بسازید", d: "با ایمیل سازمانی ثبت‌نام و تأیید کنید." },
  { t: "شرکت را ثبت کنید", d: "ساعت کاری، تعطیلات و سیاست IP یا موقعیت را تعیین کنید." },
  { t: "بات را متصل کنید", d: "بات مشترک یا بات اختصاصی شرکت خودتان." },
  { t: "تیم را دعوت کنید", d: "دعوت تکی یا ایمپورت گروهی و شروع ثبت حضور." },
];

const faqs = [
  { q: "ثبت حضور با موقعیت چقدر قابل اعتماد است؟", a: "موقعیت GPS از دستگاه کارمند می‌آید و ۱۰۰٪ غیرقابل‌جعل نیست. سیستم دقت، تازگی و نشانه‌های جعل را بررسی می‌کند و ریسک را کم می‌کند، نه صفر. برای سخت‌گیری بیشتر، حالت «IP و موقعیت» را انتخاب کنید." },
  { q: "اگر سرور ما پشت شبکه‌ی داخلی باشد، IP محلی دیده می‌شود؟", a: "نه. سرویس ابری فقط IP عمومی شبکه‌ی شما را می‌بیند (نه رنج‌هایی مثل 192.168.x.x). باید IP عمومی ثابت شرکت را ثبت کنید." },
  { q: "اگر تلگرام قطع یا فیلتر شود چه می‌شود؟", a: "ثبت تردد کارمندان از بات و Mini App تلگرام انجام می‌شود، پس به در دسترس بودن تلگرام وابسته است. پنل وب مدیر مستقل از تلگرام کار می‌کند." },
  { q: "داده‌ی شرکت ما از شرکت‌های دیگر جداست؟", a: "بله؛ هر شرکت پایگاه‌داده‌ی مستقل و نشست مستقل دارد." },
  { q: "می‌توانیم بات اختصاصی خودمان را وصل کنیم؟", a: "بله؛ توکن بات رمزنگاری‌شده نگه‌داری می‌شود و هرگز دوباره نمایش داده نمی‌شود." },
];

export default function Home() {
  return (
    <main className="lp">
      <header className="lp-nav">
        <Link href="/" className="lp-brand">Attend<span>Hub</span></Link>
        <nav aria-label="ناوبری اصلی">
          <a href="#features">امکانات</a><a href="#plans">پلن‌ها</a><a href="#faq">پرسش‌ها</a>
          <Link href="/login">ورود</Link>
          <Link className="btn-primary lp-link-btn" href="/register">ثبت‌نام</Link>
        </nav>
      </header>

      <section className="lp-hero">
        <div>
          <p className="lp-eyebrow">حضور و غیاب، برای تیم‌های واقعی</p>
          <h1>حضور دقیق، مدیریت ساده؛ از اولین دعوت تا گزارش پایان ماه</h1>
          <p className="lp-lead">{brand.name} درگاه راه‌اندازی و مدیریت حضور و غیاب تلگرامی است: شرکت را ثبت کنید، کارمندان را وارد کنید، سیاست IP یا موقعیت را انتخاب کنید و همان روز شروع کنید.</p>
          <div className="lp-cta">
            <Link className="btn-primary" href="/register">شروع رایگان</Link>
            <a href="#features">امکانات را ببینید</a>
          </div>
        </div>
        <aside className="lp-mock" aria-label="نمونه‌ی نمایشی پنل">
          <b>نمونه‌ی نمایشی · امروز</b>
          <div className="lp-mock-row"><span>علی رضایی</span><span className="lp-chip ok">حاضر ۰۸:۵۲</span></div>
          <div className="lp-mock-row"><span>سارا محمدی</span><span className="lp-chip info">دورکاری</span></div>
          <div className="lp-mock-row"><span>رضا احمدی</span><span className="lp-chip warn">تأخیر ۱۲ دقیقه</span></div>
          <div className="lp-mock-row"><span>مریم کریمی</span><span className="lp-chip info">مرخصی</span></div>
        </aside>
      </section>

      <section id="features" className="lp-section">
        <h2>هر آنچه برای حضور و غیاب لازم است</h2>
        <p className="sub">ساخته‌شده روی موتور حضور و غیابی که در یک شرکت واقعی استفاده می‌شود.</p>
        <div className="lp-grid">{features.map((f) => <article key={f.t} className="lp-card"><h3>{f.t}</h3><p>{f.d}</p></article>)}</div>
      </section>

      <section className="lp-section">
        <h2>چهار گام تا شروع</h2>
        <p className="sub">معمولاً کمتر از ده دقیقه.</p>
        <div className="lp-grid">{steps.map((s, i) => <article key={s.t} className="lp-card"><div className="lp-step-n" aria-hidden="true">{i + 1}</div><h3>{s.t}</h3><p>{s.d}</p></article>)}</div>
      </section>

      <section id="plans" className="lp-section">
        <h2>پلن‌ها</h2>
        <p className="sub">با پلن رایگان شروع کنید؛ هر زمان تیم بزرگ‌تر شد ارتقا دهید.</p>
        <div className="lp-grid">
          {plans.map((p) => (
            <article key={p.name} className={`lp-card lp-plan${p.featured ? " featured" : ""}`}>
              <h3>{p.name}</h3>
              <ul><li>تا {p.members} عضو</li><li>{p.ranges} محدوده‌ی IP</li><li>{p.fences} محدوده‌ی جغرافیایی</li></ul>
            </article>
          ))}
        </div>
        <p className="sub" style={{ marginTop: "var(--space-4)" }}>قیمت و پرداخت به‌زودی اعلام می‌شود؛ ارتقای پلن فعلاً با پشتیبانی انجام می‌شود.</p>
      </section>

      <section className="lp-section">
        <div className="lp-note"><b>صادقانه:</b> ثبت حضور با موقعیت، ریسک تقلب را کم می‌کند اما حذف نمی‌کند. برای کنترل سخت‌گیرانه‌تر از ترکیب IP و موقعیت استفاده کنید.</div>
      </section>

      <section id="faq" className="lp-section lp-faq">
        <h2>پرسش‌های متداول</h2>
        {faqs.map((f) => <details key={f.q}><summary>{f.q}</summary><p>{f.a}</p></details>)}
      </section>

      <section className="lp-section">
        <div className="lp-final">
          <h2 style={{ marginTop: 0 }}>امروز شروع کنید</h2>
          <p className="lp-lead" style={{ margin: "0 auto" }}>ثبت‌نام رایگان است و نیازی به کارت بانکی ندارد.</p>
          <div className="lp-cta" style={{ justifyContent: "center" }}><Link className="btn-primary" href="/register">ساخت حساب</Link></div>
        </div>
      </section>

      <footer className="lp-footer">
        <Link href="/about">درباره ما</Link><Link href="/terms">شرایط</Link><Link href="/privacy">حریم خصوصی</Link><Link href="/contact">تماس</Link>
      </footer>
    </main>
  );
}
