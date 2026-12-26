import { expect, test } from "@playwright/test";

test("home page shows data that came from PostgreSQL through the API", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: "Ballet Lab" })).toBeVisible();
  const techniques = page.getByRole("region", { name: "Techniques" }).getByRole("listitem");
  await expect(techniques).toHaveCount(5);
  for (const name of ["Plié", "Relevé", "Tendu", "Retiré", "Grand battement"]) {
    await expect(techniques.filter({ hasText: name })).toHaveText(`${name}experimental`);
  }
  await expect(page.getByText("Not built yet", { exact: true })).toHaveCount(0);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
  );
  expect(overflow).toBe(false);
});
