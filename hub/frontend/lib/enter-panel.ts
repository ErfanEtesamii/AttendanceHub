// ورود به پنل حضور و غیاب (SSO یک‌بارمصرف). برای هر نقش، پنل مخصوص خودش باز می‌شود (موتور بخش‌های هر نقش را فیلتر می‌کند).
export async function enterPanel(slug: string, toast: (message: string, error?: boolean) => void): Promise<boolean> {
  try {
    const response = await fetch(`/api/v1/companies/${encodeURIComponent(slug)}/panel-link`, { method: "POST", credentials: "same-origin" });
    if (response.ok) { const { url } = await response.json(); window.location.assign(url); return true; }
    toast(response.status === 503 ? "موتور حضور و غیاب به این Hub وصل نیست." : response.status === 502 ? "موتور پاسخ نداد؛ وضعیت موتور را بررسی کنید." : response.status === 404 ? "به پنل این شرکت دسترسی ندارید." : "ورود به پنل ممکن نشد. چند لحظه بعد دوباره تلاش کنید.", true);
  } catch { toast("اتصال برقرار نشد.", true); }
  return false;
}
