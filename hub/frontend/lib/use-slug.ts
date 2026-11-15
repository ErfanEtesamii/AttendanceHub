"use client";
import { use } from "react";

// params در صفحات کلاینتی Next 16 یک Promise است
export function useSlug(params: Promise<{ slug: string }>): string {
  return use(params).slug;
}
