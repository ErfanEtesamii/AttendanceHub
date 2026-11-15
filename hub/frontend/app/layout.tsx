import type { Metadata } from "next";
import "./globals.css";
import { ENGINE_CSS } from "@/lib/engine-css";

export const metadata: Metadata = { title: { default: "AttendHub | حضور و غیاب سازمانی", template: "%s | AttendHub" }, description: "درگاه امن راه‌اندازی حضور و غیاب چندشرکتی", robots: { index: true, follow: true } };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="fa" dir="rtl" suppressHydrationWarning><head>
      {/* eslint-disable-next-line @next/next/no-sync-scripts -- باید قبل از رندر اجرا شود تا تم چشمک نزند */}
      <script src="/theme-init.js" />
      {ENGINE_CSS.map((href) => <link key={href} rel="stylesheet" href={href} />)}</head><body>{children}</body></html>;
}
