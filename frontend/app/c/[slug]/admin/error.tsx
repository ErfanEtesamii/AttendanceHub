"use client";

export default function Error({ reset }: { reset: () => void }) {
  return <main className="mx-auto max-w-3xl p-8" role="alert"><h1 className="text-xl font-bold">دریافت اطلاعات شرکت ناموفق بود.</h1><button onClick={reset} className="mt-4 rounded border px-4 py-2">تلاش دوباره</button></main>;
}
