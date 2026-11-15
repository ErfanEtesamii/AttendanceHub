import Link from "next/link";
import { AuthForm } from "@/components/auth/auth-form";
export default function ForgotPasswordPage() { return <><AuthForm mode="forgot" /><p className="muted" style={{ textAlign: "center" }}><Link href="/verify">کد را دریافت کرده‌ام</Link> · <Link href="/login">بازگشت به ورود</Link></p></>; }
