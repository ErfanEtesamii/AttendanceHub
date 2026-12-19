import { expect, test } from "@playwright/test";
import { readConsoleInvitationLink, SAME_ORIGIN_HEADERS, setupOwnerWithCompany, uniqueEmail } from "./helpers";

test.describe("role-based access denial", () => {
  test("employee cannot read members/audit/plan of their own company and gets 404, not data", async ({ page }) => {
    const owner = await setupOwnerWithCompany(page, "rbac-owner");
    const employeeEmail = uniqueEmail("rbac-employee");

    await page.request.post(`/api/v1/companies/${owner.slug}/invitations`, {
      headers: SAME_ORIGIN_HEADERS,
      data: { email: employeeEmail, role: "employee" },
    });
    const link = await readConsoleInvitationLink(employeeEmail);
    const url = new URL(link);

    const employeeContext = await page.context().browser()!.newContext();
    const employeePage = await employeeContext.newPage();
    await employeePage.goto(url.pathname + url.search);
    await employeePage.getByLabel("نام و نام خانوادگی").fill("E2E Employee");
    await employeePage.getByLabel("رمز عبور").fill("Correct-Horse9!");
    await employeePage.getByRole("button", { name: "ساخت حساب و پیوستن" }).click();
    await expect(employeePage.getByRole("link", { name: "رفتن به صفحه‌ی حضور" })).toBeVisible();

    // مسیرهای ادمین/پلتفرم که فقط owner/admin/platform_admin به آن‌ها دسترسی دارند؛ تنانت هرگز نباید نشت کند.
    for (const path of [`/api/v1/companies/${owner.slug}/members`, `/api/v1/companies/${owner.slug}/audit`, `/api/v1/companies/${owner.slug}/plan`]) {
      const response = await employeePage.request.get(path);
      expect(response.status(), `${path} should be 404 for an employee, not a data leak`).toBe(404);
    }

    // از UI هم: صفحه‌ی مدیریت شرکت برای کارمند باز نمی‌شود.
    await employeePage.goto(`/c/${owner.slug}/admin/members`);
    await expect(employeePage.getByRole("heading", { level: 1 })).not.toHaveText("اعضا");

    await employeeContext.close();
  });

  test("a stranger cannot read another company's members even while logged in to their own", async ({ page }) => {
    const companyA = await setupOwnerWithCompany(page, "rbac-a");
    const otherContext = await page.context().browser()!.newContext();
    const otherPage = await otherContext.newPage();
    const companyB = await setupOwnerWithCompany(otherPage, "rbac-b");

    const crossTenant = await otherPage.request.get(`/api/v1/companies/${companyA.slug}/members`);
    expect(crossTenant.status()).toBe(404);
    expect(companyA.slug).not.toBe(companyB.slug);

    await otherContext.close();
  });
});
