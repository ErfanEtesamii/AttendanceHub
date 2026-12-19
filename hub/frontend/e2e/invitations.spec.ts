import { expect, test } from "@playwright/test";
import { readConsoleInvitationLink, SAME_ORIGIN_HEADERS, setupOwnerWithCompany, uniqueEmail } from "./helpers";

test.describe("invitations", () => {
  test("owner invites a teammate by email; invitee accepts and gets membership", async ({ page }) => {
    const owner = await setupOwnerWithCompany(page, "invite-owner");
    const inviteeEmail = uniqueEmail("invitee");

    const invited = await page.request.post(`/api/v1/companies/${owner.slug}/invitations`, {
      headers: SAME_ORIGIN_HEADERS,
      data: { email: inviteeEmail, role: "employee" },
    });
    expect(invited.ok(), await invited.text()).toBeTruthy();

    const link = await readConsoleInvitationLink(inviteeEmail);
    const url = new URL(link);

    // پذیرش دعوت‌نامه با یک نشست مرورگر تازه (بدون کوکی صاحب‌شرکت).
    const inviteeContext = await page.context().browser()!.newContext();
    const inviteePage = await inviteeContext.newPage();
    await inviteePage.goto(url.pathname + url.search);
    await expect(inviteePage.getByRole("heading", { name: "دعوت به شرکت invite-owner" })).toBeVisible();
    await inviteePage.getByLabel("نام و نام خانوادگی").fill("E2E Invitee");
    await inviteePage.getByLabel("رمز عبور").fill("Correct-Horse9!");
    await inviteePage.getByRole("button", { name: "ساخت حساب و پیوستن" }).click();
    await expect(inviteePage.getByRole("link", { name: "رفتن به صفحه‌ی حضور" })).toBeVisible();

    // عضویت واقعاً در سمت سرور ثبت شده: صاحب‌شرکت باید آن را در فهرست اعضا ببیند.
    const members = await page.request.get(`/api/v1/companies/${owner.slug}/members`);
    const list = (await members.json()) as { email: string; role: string }[];
    expect(list.some((member) => member.email === inviteeEmail && member.role === "employee")).toBeTruthy();

    await inviteeContext.close();
  });
});
