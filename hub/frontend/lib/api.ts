// fetch کمکی با خطای فارسی قابل‌فهم (نه پیام خام سرور)
export class ApiError extends Error { constructor(public status: number, message: string) { super(message); } }

const BY_STATUS: Record<number, string> = {
  400: "اطلاعات واردشده معتبر نیست.", 401: "نشست شما منقضی شده؛ دوباره وارد شوید.", 403: "اجازه‌ی این کار را ندارید.", 404: "مورد پیدا نشد.",
  409: "این مورد قبلاً ثبت شده یا با وضعیت فعلی در تعارض است.", 413: "حجم داده بیش از حد مجاز است.", 422: "اطلاعات واردشده معتبر نیست.", 429: "تعداد درخواست‌ها زیاد بود؛ کمی بعد دوباره تلاش کنید.",
  502: "سرویس موتور حضور پاسخ نداد.", 503: "این قابلیت هنوز تنظیم نشده است.",
};

export async function api<T = unknown>(path: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  const { json, ...rest } = init ?? {};
  let res: Response;
  try {
    res = await fetch(`/api/v1${path}`, { credentials: "same-origin", ...rest, headers: { ...(json !== undefined ? { "Content-Type": "application/json" } : {}), ...(rest.headers ?? {}) }, body: json !== undefined ? JSON.stringify(json) : rest.body });
  } catch { throw new ApiError(0, "اتصال برقرار نشد؛ اینترنت یا سرور را بررسی کنید."); }
  if (!res.ok) throw new ApiError(res.status, BY_STATUS[res.status] ?? "خطای غیرمنتظره؛ دوباره تلاش کنید.");
  return (res.status === 204 ? undefined : await res.json().catch(() => undefined)) as T;
}
