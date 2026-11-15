import Link from "next/link";
import { ThemeToggle } from "@/components/theme-toggle";

// قاب ورود موتور (public-admin/index.html): کارت دوپانله با پنل برند و الگوی هندسی
export default function AuthLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <main className="login-screen">
      <div className="login-card">
        <div className="login-brand-panel" aria-hidden="true">
          <div className="login-brand-art">
            <svg viewBox="0 0 240 180"><path d="M35 142c22-50 47-81 86-86 38-5 66 20 84 67" /><circle cx="82" cy="75" r="25" /><path d="M82 62v16l12 8M48 142h144M146 54h43M168 32v44" /></svg>
          </div>
          <p>حضور و غیاب شرکت شما، آماده در چند دقیقه</p>
          <p className="login-brand-lead">ثبت شرکت، دعوت کارمندان و تعیین روش حضور با IP یا لوکیشن؛ همه در یک درگاه امن.</p>
        </div>
        <div className="login-form-panel">
          <div className="brand brand-center"><div className="brand-mark"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg></div></div>
          {children}
          <p className="muted" style={{ textAlign: "center" }}><Link href="/">← بازگشت به صفحه اصلی</Link></p>
        </div>
      </div>
      <ThemeToggle />
    </main>
  );
}
