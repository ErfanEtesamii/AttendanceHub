import Link from "next/link";

export default async function AttendancePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return <main className="mx-auto max-w-2xl p-8">
    <h1 className="text-2xl font-bold">حضور و غیاب</h1>
    <p className="mt-4">موتور حضور و غیاب هنوز به این پنل متصل نشده است. پس از اتصال موتور، گزارش‌ها و رخدادهای حضور اینجا نمایش داده می‌شوند.</p>
    <Link href={`/c/${encodeURIComponent(slug)}/admin`} className="mt-6 inline-block text-blue-700 underline">بازگشت به نمای کلی شرکت</Link>
  </main>;
}
