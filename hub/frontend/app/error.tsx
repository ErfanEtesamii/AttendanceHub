"use client";
import { PageFrame } from "@/components/public/page-frame";
export default function ErrorPage({ reset }: { reset: () => void }) {
  return <PageFrame title="مشکلی پیش آمد" role="alert"><p>لطفاً دوباره تلاش کنید.</p><button type="button" className="btn primary" onClick={reset}>تلاش دوباره</button></PageFrame>;
}
