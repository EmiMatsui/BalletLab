/** What every browser test needs: signing in, settings and screenshots. */
import { expect, type Page, test } from "@playwright/test";

// These tests leave their sessions, and one small generated clip per run, with
// the made-up users e2e-desktop and e2e-phone.

/** One user per screen size, so tests running together do not share settings. */
export function headersFor() {
  const token = process.env[`E2E_TOKEN_${test.info().project.name.toUpperCase()}`] ?? "";
  expect(token, "Run with `make e2e`, which creates test tokens").not.toBe("");
  return { Authorization: `Bearer ${token}` };
}

export async function setKeepVideos(page: Page, keep: boolean) {
  const response = await page.request.patch("/api/v1/users/me/profile", {
    headers: headersFor(),
    data: { keep_raw_video: keep, keep_derived_data: false, spoken_cues: false },
  });
  expect(response.status()).toBe(200);
}

export async function signIn(page: Page) {
  await page.goto("/#/practice");
  const token = headersFor().Authorization.replace("Bearer ", "");
  await page.getByLabel("Local test token").fill(token);
  await page.getByRole("button", { name: "Sign in" }).click();
}

export async function screenshot(page: Page, name: string) {
  const folder = process.env.SHOT;
  if (!folder) return;
  await page.screenshot({ path: `${folder}/${name}-${test.info().project.name}.png`, fullPage: true });
}

/** Nothing sticks out of the page, on a wide or a narrow screen. */
export async function expectNoSideScroll(page: Page) {
  const [content, screen] = await page.evaluate(() => [
    document.documentElement.scrollWidth,
    document.documentElement.clientWidth,
  ]);
  expect(content).toBe(screen);
}
