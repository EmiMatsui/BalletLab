import { expect, test } from "@playwright/test";
import { expectNoSideScroll, screenshot, signIn } from "./support/app";
import { makeClip } from "./support/clips";

test("two videos are compared in the browser, with timing kept apart from depth", async ({ page }) => {
  test.setTimeout(150_000);
  await signIn(page);
  await page.getByRole("link", { name: "Compare" }).click();
  const yours = page.getByLabel("Choose: your video");
  await expect(yours).toBeEnabled();
  const sent: string[] = [];
  page.on("request", (request) => {
    if (request.method() !== "GET") sent.push(request.url());
  });
  await yours.setInputFiles(await makeClip(page, 4, [[0, 5], [1, 5], [2, 60], [3, 5], [4, 5]]));
  await page
    .getByLabel("Choose: reference video")
    .setInputFiles(await makeClip(page, 5, [[0, 5], [1, 5], [2.5, 90], [4, 5], [5, 5]]));
  await page.getByRole("button", { name: "Compare", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Side by side" })).toBeVisible({ timeout: 60_000 });
  const cells = async (row: number) =>
    (await page.getByRole("table").locator("tbody tr").nth(row).getByRole("cell").allTextContents()).map(parseFloat);
  const [mine = 0, theirs = 0] = await cells(0);
  expect(Math.abs(mine - 60)).toBeLessThanOrEqual(10);
  expect(Math.abs(theirs - 90)).toBeLessThanOrEqual(10);
  const [quick = 0, slow = 0] = await cells(1);
  expect(slow).toBeGreaterThan(quick);

  // In the middle of the match, each video shows its own lowest moment.
  const slider = page.getByLabel("Move through the plié");
  const middle = Math.round(Number(await slider.getAttribute("max")) / 2);
  await slider.fill(String(middle));
  const time = (name: string) =>
    page.getByLabel(name, { exact: true }).evaluate((v: HTMLVideoElement) => v.currentTime);
  await expect.poll(async () => Math.abs((await time("Your video")) - 2)).toBeLessThan(0.5);
  await expect.poll(async () => Math.abs((await time("Reference video")) - 2.5)).toBeLessThan(0.6);
  await screenshot(page, "compare");
  expect(sent).toEqual([]);
  await expectNoSideScroll(page);
});
