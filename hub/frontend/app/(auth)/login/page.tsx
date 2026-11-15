import Link from "next/link";
import { Suspense } from "react";
import { AuthForm } from "@/components/auth/auth-form";
export default function LoginPage() { return <><Suspense><AuthForm mode="login" /></Suspense><p className="muted" style={{ textAlign: "center" }}>حساب ندارید؟ <Link href="/register">ثبت‌نام</Link> · <Link href="/forgot-password">فراموشی رمز</Link></p></>; }
