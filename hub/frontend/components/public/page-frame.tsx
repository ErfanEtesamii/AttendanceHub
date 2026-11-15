import Link from "next/link";

// قاب ساده‌ی صفحات عمومی/خطا با کارت موتور (.card) و برند
export function PageFrame({ title, children, wide, role }: { title: string; children?: React.ReactNode; wide?: boolean; role?: "alert" }) {
  return (
    <main className="login-screen" aria-busy={role ? undefined : undefined}>
      <div className="card" role={role} style={{ width: "min(100%, " + (wide ? "760px" : "460px") + ")", padding: 28 }}>
        <div className="brand brand-center"><div className="brand-mark"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg></div></div>
        <h1 style={{ textAlign: "center" }}>{title}</h1>
        <div className="u-copy">{children}</div>
        <p className="muted" style={{ textAlign: "center" }}><Link href="/">← صفحه اصلی</Link></p>
      </div>
    </main>
  );
}
