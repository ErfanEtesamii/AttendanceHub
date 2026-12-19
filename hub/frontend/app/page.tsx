import Link from "next/link";
import { brand } from "@/config/brand";
import { ThemeToggle } from "@/components/theme-toggle";
import { BrandMark } from "@/components/landing/brand-mark";
import { HeroBoard } from "@/components/landing/hero-board";
import { MethodTabs } from "@/components/landing/method-tabs";
import { FeaturePicker } from "@/components/landing/feature-picker";
import { ScrollReveal } from "@/components/landing/scroll-reveal";
import "./landing.css";

// ارقام پلن‌ها باید با hub/backend/app/plans.py یکی بماند.
const plans = [
  { name: "رایگان", who: "برای شروع و تیم‌های کوچک", members: 10, ranges: 1, fences: 1, featured: false },
  { name: "تیم", who: "برای شرکت‌های در حال رشد", members: 50, ranges: 5, fences: 5, featured: true },
  { name: "سازمانی", who: "برای چند شعبه و تیم‌های بزرگ", members: 500, ranges: 20, fences: 50, featured: false },
];

const steps = [
  { t: "حساب بسازید", d: "با ایمیل سازمانی ثبت‌نام و تأیید کنید." },
  { t: "شرکت را ثبت کنید", d: "ساعت کاری، روز تعطیل و روش حضور (شبکه یا موقعیت) را تعیین کنید." },
  { t: "بات را وصل کنید", d: "بات مشترک را بردارید یا بات اختصاصی شرکت خودتان را بگذارید." },
  { t: "تیم را دعوت کنید", d: "تکی دعوت کنید یا فایل Excel/CSV را یک‌جا بارگذاری کنید." },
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
        <div className="lp-wrap lp-nav-in">
          <Link href="/" className="lp-brand" aria-label={`${brand.name}، صفحه‌ی اصلی`}><BrandMark size={34} /><span>Attend<b>Hub</b></span></Link>
          <nav aria-label="ناوبری اصلی">
            <a href="#methods">روش ثبت حضور</a><a href="#features">امکانات</a><a href="#plans">پلن‌ها</a><a href="#faq">پرسش‌ها</a>
          </nav>
          <div className="lp-nav-cta"><Link href="/login" className="lp-ghost">ورود</Link><Link href="/register" className="lp-solid">شروع رایگان</Link></div>
        </div>
      </header>

      <section className="lp-hero">
        <div className="lp-orb lp-orb-a" aria-hidden="true" />
        <div className="lp-orb lp-orb-b" aria-hidden="true" />
        <div className="lp-wrap lp-hero-in">
          <div className="lp-hero-copy">
            <h1>ببینید چه کسی سر&nbsp;کار است؛ <span className="lp-grad">بی‌پیگیری و بی‌اکسل</span></h1>
            <p>کارمندان ورود و خروج را از تلگرام ثبت می‌کنند. شما همه‌ی تیم را در یک تابلوی زنده می‌بینید و گزارش پایان ماه خودش آماده است.</p>
            <div className="lp-cta">
              <Link href="/register" className="lp-solid lp-big">ساخت شرکت، رایگان</Link>
              <a href="#methods" className="lp-ghost lp-big">دیدن روش کار</a>
            </div>
            <ul className="lp-facts">
              <li>بدون کارت بانکی</li><li>راه‌اندازی در چند دقیقه</li><li>داده‌ی هر شرکت جدا</li>
            </ul>
          </div>
          <HeroBoard />
        </div>
      </section>

      <section id="methods" className="lp-sec">
        <div className="lp-wrap">
          <header className="lp-sec-head"><h2>خودتان تعیین کنید حضور از کجا معتبر است</h2><p>دو روش، قابل تغییر در هر زمان از تنظیمات شرکت.</p></header>
          <MethodTabs />
        </div>
      </section>

      <section id="features" className="lp-sec lp-sec-tint">
        <div className="lp-wrap">
          <header className="lp-sec-head"><h2>هر چیزی که تیم شما روزانه لازم دارد</h2><p>روی موتور حضور و غیابی ساخته شده که در یک شرکت واقعی هر روز استفاده می‌شود.</p></header>
          <div className="lp-bento">
            <article className="b b-tg">
              <h3>ثبت حضور از داخل تلگرام</h3>
              <p>ورود، خروج، استراحت و دورکاری با یک دکمه. نیازی به نصب اپ جدید نیست.</p>
              <div className="chat" aria-hidden="true">
                <div className="bub in">ورود ثبت شد ✓<small>۰۸:۵۲</small></div>
                <div className="bub me">شروع استراحت</div>
                <div className="bub in">استراحت شروع شد<small>۱۰:۳۰</small></div>
              </div>
            </article>
            <article className="b b-cal">
              <h3>تقویم شمسی و مرخصی</h3>
              <p>تعطیلات رسمی، مرخصی، مأموریت و اضافه‌کاری با تأیید سرپرست.</p>
              <div className="cal" aria-hidden="true">{Array.from({ length: 21 }, (_, i) => <i key={i} className={[3, 4, 10, 11, 17, 18].includes(i) ? "off" : i === 8 ? "today" : i === 14 || i === 15 ? "leave" : ""}>{(i + 1).toLocaleString("fa-IR")}</i>)}</div>
            </article>
            <article className="b b-iso">
              <h3>هر شرکت، دیتابیس جدا</h3>
              <p>داده و نشست هر شرکت از شرکت‌های دیگر کاملاً مستقل است.</p>
            </article>
            <article className="b b-csv">
              <h3>ورود گروهی با Excel یا CSV</h3>
              <p>پیش‌نمایش خطای هر ردیف را قبل از ارسال دعوت‌نامه‌ها ببینید.</p>
              <div className="rows" aria-hidden="true"><span className="ok">ali@acme.ir</span><span className="ok">sara@acme.ir</span><span className="err">reza@acme (ایمیل نامعتبر)</span></div>
            </article>
            <article className="b b-audit">
              <h3>گزارش ماهانه و ردپای هر تغییر</h3>
              <p>چه کسی، چه زمانی، چه چیزی را تغییر داد؛ برای تغییرهای حساس همیشه ثبت می‌شود.</p>
              <ul className="log" aria-hidden="true"><li><b>تغییر سیاست حضور</b><span>مدیر · ۱۴:۰۲</span></li><li><b>تأیید مرخصی</b><span>سرپرست · ۱۱:۴۰</span></li><li><b>اصلاح رکورد ورود</b><span>مدیر · ۰۹:۱۵</span></li></ul>
            </article>
          </div>
        </div>
      </section>

      <section className="lp-sec">
        <div className="lp-wrap">
          <header className="lp-sec-head"><h2>چهار قدم تا اولین ثبت حضور</h2><p>معمولاً کمتر از ده دقیقه.</p></header>
          <ol className="lp-steps">{steps.map((s, i) => <li key={s.t}><span aria-hidden="true">{(i + 1).toLocaleString("fa-IR")}</span><h3>{s.t}</h3><p>{s.d}</p></li>)}</ol>
        </div>
      </section>

      <section id="plans" className="lp-sec lp-sec-tint">
        <div className="lp-wrap">
          <header className="lp-sec-head"><h2>با رایگان شروع کنید، هر وقت لازم شد ارتقا دهید</h2><p>قیمت و پرداخت به‌زودی اعلام می‌شود؛ ارتقای پلن فعلاً با پشتیبانی انجام می‌شود.</p></header>
          <div className="lp-plans">
            {plans.map((p) => (
              <article key={p.name} className={`lp-plan${p.featured ? " featured" : ""}`}>
                {p.featured && <em>پیشنهاد برای اکثر شرکت‌ها</em>}
                <h3>{p.name}</h3><p>{p.who}</p>
                <ul><li>تا <b>{p.members.toLocaleString("fa-IR")}</b> عضو</li><li><b>{p.ranges.toLocaleString("fa-IR")}</b> محدوده‌ی IP</li><li><b>{p.fences.toLocaleString("fa-IR")}</b> محدوده‌ی جغرافیایی</li><li>بات تلگرام و Mini App</li></ul>
                <Link href="/register" className={p.featured ? "lp-solid" : "lp-ghost"}>شروع با پلن {p.name}</Link>
              </article>
            ))}
          </div>
          <FeaturePicker basePriceLabel="قیمت پلن پایه" />
        </div>
      </section>

      <section className="lp-sec">
        <div className="lp-wrap lp-narrow">
          <div className="lp-note"><b>صادقانه:</b> ثبت حضور با موقعیت، ریسک تقلب را کم می‌کند اما حذف نمی‌کند. ثبت حضور وابسته به در دسترس بودن تلگرام است.</div>
        </div>
      </section>

      <section id="faq" className="lp-sec">
        <div className="lp-wrap lp-narrow lp-faq">
          <header className="lp-sec-head"><h2>پرسش‌های متداول</h2></header>
          {faqs.map((f) => <details key={f.q}><summary>{f.q}</summary><p>{f.a}</p></details>)}
        </div>
      </section>

      <section className="lp-final">
        <div className="lp-wrap">
          <BrandMark size={52} />
          <h2>تابلوی حضور تیم‌تان را امروز بسازید</h2>
          <p>ثبت‌نام رایگان است و نیازی به کارت بانکی ندارد.</p>
          <Link href="/register" className="lp-solid lp-big">ساخت شرکت، رایگان</Link>
        </div>
      </section>

      <footer className="lp-footer">
        <div className="lp-wrap lp-footer-in">
          <Link href="/" className="lp-brand"><BrandMark size={28} /><span>Attend<b>Hub</b></span></Link>
          <nav aria-label="پیوندهای پایین صفحه"><Link href="/about">درباره ما</Link><Link href="/terms">شرایط</Link><Link href="/privacy">حریم خصوصی</Link><Link href="/contact">تماس</Link></nav>
        </div>
      </footer>
      <ThemeToggle />
      <ScrollReveal />
    </main>
  );
}
