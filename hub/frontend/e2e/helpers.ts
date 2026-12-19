// در توسعه (ENVIRONMENT != production) هم کد OTP و هم لینک دعوت‌نامه در لاگ بک‌اند چاپ می‌شوند
// (ConsoleOtpSender / ConsoleInvitationSender). این کمک‌تابع‌ها همان لاگ را از کانتینر docker compose
// می‌خوانند تا تست‌های E2E بدون دخالت دستی کاربر اجرا شوند. فقط برای استک محلی docker compose کار می‌کند.
import { execSync } from "node:child_process";
import type { Page } from "@playwright/test";

const COMPOSE_DIR = process.env.E2E_COMPOSE_DIR ?? "..";
const BACKEND_SERVICE = process.env.E2E_BACKEND_SERVICE ?? "backend";

function backendLogs(tail = 8000): string {
  return execSync(`docker compose logs ${BACKEND_SERVICE} --no-color --tail ${tail}`, {
    cwd: COMPOSE_DIR,
    encoding: "utf8",
    maxBuffer: 1024 * 1024 * 16,
  });
}

/** آخرین کد OTP ارسال‌شده برای (email, purpose) را از لاگ کنسول بک‌اند می‌خواند. */
export async function readConsoleOtp(email: string, purpose: string, attempts = 10): Promise<string> {
  const needle = `purpose=${purpose} recipient=${email.toLowerCase()}`;
  for (let i = 0; i < attempts; i += 1) {
    const lines = backendLogs().split("\n").filter((line) => line.includes(needle));
    const last = lines.at(-1);
    const match = last?.match(/code=(\d{6})/);
    if (match) return match[1];
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`OTP not found in backend logs for purpose=${purpose} recipient=${email}`);
}

/** آخرین لینک دعوت‌نامه‌ی ارسال‌شده به این ایمیل را از لاگ کنسول بک‌اند می‌خواند. */
export async function readConsoleInvitationLink(email: string, attempts = 10): Promise<string> {
  const needle = `[DEV MAIL] to=${email.toLowerCase()}`;
  for (let i = 0; i < attempts; i += 1) {
    const lines = backendLogs().split("\n");
    const idx = lines.findLastIndex((line) => line.includes(needle));
    if (idx !== -1) {
      const linkLine = lines.slice(idx, idx + 3).find((line) => line.includes("[DEV MAIL] link="));
      const match = linkLine?.match(/link=(\S+)/);
      if (match) return match[1];
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`Invitation link not found in backend logs for recipient=${email}`);
}

/** آخرین کد پیامکی ارسال‌شده به این شماره را از لاگ کنسول بک‌اند می‌خواند (ConsoleSmsProvider، فقط در توسعه). */
export async function readConsoleSms(phoneE164: string, attempts = 10): Promise<string> {
  const needle = `[DEV SMS] to=${phoneE164}`;
  for (let i = 0; i < attempts; i += 1) {
    const lines = backendLogs().split("\n").filter((line) => line.includes(needle));
    const match = lines.at(-1)?.match(/code=(\d{6})/);
    if (match) return match[1];
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`SMS code not found in backend logs for ${phoneE164}`);
}

// بک‌اند درخواست‌های حالت‌تغییردهنده‌ی دارای کوکی نشست را بدون Origin هم‌مبدأ رد می‌کند (ضدِ CSRF، app/main.py)؛
// پراکسی Next.js فقط هدر Origin را عبور می‌دهد (sec-fetch-site را فیلتر می‌کند)، پس همین باید دستی تنظیم شود.
export const SAME_ORIGIN_HEADERS = { origin: process.env.E2E_BASE_URL ?? "http://localhost:3000" };

export function uniqueEmail(label: string): string {
  return `e2e.${label}.${Date.now()}.${Math.floor(Math.random() * 10000)}@example.com`;
}

/**
 * با تماس مستقیم API (نه UI) یک صاحب‌شرکت تازه و شرکت IP او را می‌سازد و روی همان `page` وارد می‌شود.
 * برای تست‌هایی که رفتار دیگری را بررسی می‌کنند (نه خودِ onboarding) به‌عنوان آماده‌سازی سریع و پایدار استفاده می‌شود؛
 * جریان onboarding خودش در onboarding.spec.ts از طریق UI آزموده می‌شود.
 */
export async function setupOwnerWithCompany(page: Page, label: string): Promise<{ email: string; slug: string; name: string }> {
  const email = uniqueEmail(label);
  const safeLabel = label.toLowerCase().replace(/[^a-z0-9]/g, "_");
  const username = `e2e_${safeLabel}_${Date.now()}`.slice(0, 32);
  const password = "Correct-Horse9!";
  const name = `E2E ${label} Owner`;

  await page.request.post("/api/v1/auth/register", { data: { email, username, password, name }, headers: SAME_ORIGIN_HEADERS });
  const otp = await readConsoleOtp(email, "verify_email");
  await page.request.post("/api/v1/auth/otp/verify", { data: { email, code: otp, purpose: "verify_email" }, headers: SAME_ORIGIN_HEADERS });

  const phoneLocal = `09${(Date.now() + Math.floor(Math.random() * 1000)).toString().slice(-9)}`;
  await page.request.post("/api/v1/auth/phone/request", { data: { phone: phoneLocal }, headers: SAME_ORIGIN_HEADERS });
  const smsCode = await readConsoleSms(`+98${phoneLocal.slice(1)}`);
  await page.request.post("/api/v1/auth/phone/verify", { data: { phone: phoneLocal, code: smsCode }, headers: SAME_ORIGIN_HEADERS });

  const slug = `e2e-${label}-${Date.now()}`.toLowerCase().slice(0, 60);
  const created = await page.request.post("/api/v1/companies", {
    headers: SAME_ORIGIN_HEADERS,
    data: {
      name: `شرکت ${label}`, name_en: null, slug, industry: null, employee_count_range: null, city: null,
      phone: null, registration_id: null, timezone: "Asia/Tehran", weekend_days: [4], half_day_weekdays: [3],
      work_start: "09:00", work_end: "17:00", late_grace_minutes: 15,
      mode: "ip", allowed_cidr: "192.168.10.0/24", ip_ranges: [{ cidr: "192.168.10.0/24", label: "Primary network" }], geofences: null,
      latitude: null, longitude: null, radius_meters: null, bot_mode: "shared", dedicated_token: null,
    },
  });
  if (!created.ok()) throw new Error(`company create failed: ${created.status()} ${await created.text()}`);
  const body = (await created.json()) as { slug: string };
  return { email, slug: body.slug, name };
}
