import { expect, test } from "@playwright/test";
import { readConsoleOtp, readConsoleSms, uniqueEmail } from "./helpers";

test.describe("onboarding", () => {
  test("verified user can create an IP company", async ({ page }) => {
    const email = uniqueEmail("onboarding");
    const username = `e2e_${Date.now()}`;
    await page.goto("/register");
    await page.getByLabel("نام و نام خانوادگی").fill("E2E User");
    await page.getByLabel("نام کاربری").fill(username);
    await page.getByLabel("ایمیل").fill(email);
    await page.getByLabel("رمز عبور").fill("Correct-Horse9!");
    await page.getByRole("button", { name: "ساخت حساب" }).click();
    const otp = await readConsoleOtp(email, "verify_email");
    await page.getByLabel("کد شش‌رقمی").fill(otp);
    await page.getByRole("button", { name: "تأیید و ورود" }).click();
    await expect(page).toHaveURL(/\/dashboard/);
    await page.getByRole("link", { name: "ثبت شرکت" }).click();

    // ساخت شرکت به موبایل تأییدشده نیاز دارد؛ یک‌بار با کد پیامکیِ کنسول (فقط در توسعه) تأیید می‌شود.
    const phoneLocal = `09${Date.now().toString().slice(-9)}`;
    await page.getByLabel("شماره‌ی موبایل").fill(phoneLocal);
    await page.getByRole("button", { name: "ارسال کد پیامکی" }).click();
    const smsCode = await readConsoleSms(`+98${phoneLocal.slice(1)}`);
    await page.getByLabel("کد ۶ رقمی — رقم 1").fill(smsCode);
    await page.getByRole("button", { name: "تأیید" }).click();

    await page.getByLabel("نام شرکت").fill("E2E IP Company");
    await page.getByLabel("شناسهٔ URL").fill(`e2e-ip-${Date.now()}`);
    await page.getByRole("button", { name: "بعدی" }).click(); // ۱ شرکت → ۲ ساعت کار
    await page.getByRole("button", { name: "بعدی" }).click(); // ۲ ساعت کار (پیش‌فرض‌ها معتبرند) → ۳ روش حضور
    await page.getByRole("radio", { name: "IP سازمان" }).click();
    await page.getByLabel("IP یا CIDR مجاز").fill("192.168.10.0/24");
    await page.getByRole("button", { name: "بعدی" }).click(); // ۳ روش حضور → ۴ بات
    await page.getByRole("button", { name: "بعدی" }).click(); // ۴ بات (پیش‌فرض بات مشترک) → ۵ مرور
    await page.getByLabel("شرایط استفاده را خوانده‌ام و می‌پذیرم.").check();
    await page.getByRole("button", { name: "ثبت شرکت" }).click();
    await page.getByRole("link", { name: "ورود به پنل مدیریت" }).click();
    await expect(page).toHaveURL(/\/c\/.*\/admin/);
  });
});
