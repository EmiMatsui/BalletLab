import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { expect, type Page, test } from "@playwright/test";
import { expectNoSideScroll, headersFor, screenshot, signIn } from "./support/app";

test("settings are kept and goals are suggested in practice", async ({ page }) => {
  await page.request.patch("/api/v1/users/me/profile", {
    headers: headersFor(),
    data: { goals: [], experience_level: null },
  });
  await signIn(page);
  await page.getByRole("link", { name: "Settings" }).click();
  await page.getByLabel("Experience").selectOption("Beginner");
  await page.getByLabel("New goal").fill("Keep heels down");
  await page.getByLabel("New goal").press("Enter");
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect(page.getByText("Settings saved.")).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Experience")).toHaveValue("beginner");
  await expect(page.getByRole("list", { name: "Your goals" })).toContainText("Keep heels down");
  await screenshot(page, "settings");
  await expectNoSideScroll(page);
  await page.getByRole("link", { name: "Practice" }).click();
  await expect(page.locator("#goals option")).toHaveAttribute("value", "Keep heels down");
});

test("deleting the account signs out every tab, and an old token cannot bring it back", async ({ page, context }, info) => {
  // Someone else than in the other tests, who need their accounts.
  const newToken = async () => {
    // Tokens hold whole seconds. One from the same second as a deletion is refused,
    // because it could be older.
    await page.waitForTimeout(1000);
    const command = ["run", "python", "scripts/dev_token.py", `e2e-leaving-${info.project.name}`];
    return (await promisify(execFile)("uv", command, { cwd: "../backend" })).stdout.trim();
  };
  const enter = async (tab: Page, token: string) => {
    await tab.goto("/#/settings");
    await tab.getByLabel("Local test token").fill(token);
    await tab.getByRole("button", { name: "Sign in" }).click();
    await expect(tab.getByRole("button", { name: "Save settings" })).toBeVisible();
  };
  const old = await newToken();
  const other = await context.newPage();
  await enter(page, old);
  await enter(other, old);
  await page.getByLabel("New goal").fill("Leave no trace");
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect(page.getByText("Settings saved.")).toBeVisible();

  await page.getByRole("button", { name: "Delete my account" }).click();
  await screenshot(page, "delete-account");
  await page.getByRole("button", { name: "Yes, delete" }).click();
  await expect(page.getByRole("alert")).toHaveText("Your account was deleted.");
  await other.getByRole("link", { name: "Past sessions" }).click();
  await expect(other.getByRole("alert")).toContainText("This account was deleted.");
  await other.getByLabel("Local test token").fill(old);
  await other.getByRole("button", { name: "Sign in" }).click();
  await expect(other.getByRole("alert")).toContainText("This account was deleted.");

  await enter(page, await newToken());
  await expect(page.getByRole("list", { name: "Your goals" })).toHaveCount(0);
  await page.getByRole("button", { name: "Delete my account" }).click(); // tidy up
  await page.getByRole("button", { name: "Yes, delete" }).click();
  await expect(page.getByRole("alert")).toHaveText("Your account was deleted.");
});
