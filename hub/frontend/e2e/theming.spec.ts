import { expect, test } from "@playwright/test";

// رگرسیون باگ: هیرو/بخش پایانی/فوتر لندینگ رنگ hardcode داشتند و همیشه تیره می‌ماندند، حتی وقتی بقیه‌ی صفحه
// (نوار بالا) با انتخاب تم روشن می‌شد — ظاهر نصفه‌کاره. حالا همه از توکن‌های تم (data-theme) می‌آیند.
test.describe("theming", () => {
  const luminance = (rgb: string) => {
    const [r, g, b] = rgb.match(/\d+/g)!.map(Number);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };

  test("landing page hero follows the light/dark theme, matching the page background", async ({ page }) => {
    await page.goto("/");
    // پس‌زمینه‌ی خودِ ریشه‌ی صفحه (var(--bg) تمیز، بدون شفافیت/color-mix) به‌عنوان مرجعِ «تم فعلی».
    const pageBg = () => page.locator(".lp").evaluate((el) => getComputedStyle(el).backgroundColor);
    const heroBg = () => page.locator(".lp-hero").evaluate((el) => getComputedStyle(el).backgroundColor);

    await page.evaluate(() => document.documentElement.setAttribute("data-theme", "light"));
    expect(luminance(await heroBg()), "hero must be light, like the rest of the page, when data-theme=light").toBeGreaterThan(128);
    expect(luminance(await pageBg())).toBeGreaterThan(128);

    await page.evaluate(() => document.documentElement.setAttribute("data-theme", "dark"));
    expect(luminance(await heroBg()), "hero must stay dark in dark theme (no visual regression)").toBeLessThan(128);
    expect(luminance(await pageBg())).toBeLessThan(128);
  });
});
