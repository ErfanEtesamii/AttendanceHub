import Link from "next/link";
import { Suspense } from "react";
import { AuthForm } from "@/components/auth/auth-form";
export default function RegisterPage() { return <><Suspense><AuthForm mode="register" /></Suspense><p className="muted" style={{ textAlign: "center" }}>حساب دارید؟ <Link href="/login">ورود</Link></p></>; }
