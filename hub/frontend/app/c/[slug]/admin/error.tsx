"use client";
import { ErrorState } from "@/components/ui/kit";
export default function Error({ reset }: { reset: () => void }) { return <ErrorState message="دریافت اطلاعات شرکت ناموفق بود." onRetry={reset} />; }
