"use client";

import { useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";

import { PageFrame } from "@/components/public/page-frame";
import fa from "../../messages/fa.json";
import en from "../../messages/en.json";

function safePath(value: string | null): string {
  return value && value.startsWith("/") && !value.startsWith("//") && !value.startsWith("/\\")
    ? value
    : "/dashboard";
}

export default function RefreshSessionPage() {
  const router = useRouter();
  const params = useSearchParams();
  const callback = safePath(params.get("callbackUrl"));

  useEffect(() => {
    async function goToLogin() {
      await fetch("/api/v1/auth/logout", { method: "POST", credentials: "same-origin" }).catch(() => undefined);
      router.replace(`/login?callbackUrl=${encodeURIComponent(callback)}`);
    }
    fetch("/api/v1/auth/refresh", { method: "POST", credentials: "same-origin" })
      .then((response) => {
        if (response.ok) {
          router.replace(callback);
          router.refresh();
        } else {
          void goToLogin();
        }
      })
      .catch(() => { void goToLogin(); });
  }, [callback, router]);

  const locale = typeof document !== "undefined" && document.documentElement.lang === "en" ? "en" : "fa";
  return <PageFrame title={locale === "en" ? en.session.refreshing : fa.session.refreshing} />;
}
