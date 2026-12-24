import { expect, type Page, test } from "@playwright/test";

const token = process.env.E2E_TOKEN ?? "";

async function signIn(page: Page) {
  expect(token, "Run with `make e2e`, which creates a test token").not.toBe("");
  await page.goto("/#/practice");
  await page.getByLabel("Local test token").fill(token);
  await page.getByRole("button", { name: "Sign in" }).click();
}

test("blocked camera is explained", async ({ page }) => {
  await signIn(page);
  await page.getByRole("button", { name: "Turn on camera" }).click();
  await expect(page.getByRole("alert")).toContainText("Camera access is blocked");
});

test("records with the camera, plays it back, and uploads no video", async ({ page, context }) => {
  await context.grantPermissions(["camera"]);
  const sent: { type: string; bytes: number }[] = [];
  page.on("request", (request) => {
    if (!request.url().startsWith("http")) return;
    const type = request.headers()["content-type"] ?? "none";
    if (request.method() !== "GET") sent.push({ type, bytes: request.postDataBuffer()?.length ?? 0 });
  });
  await signIn(page);
  await page.getByRole("button", { name: "Turn on camera" }).click();
  const created = page.waitForResponse((r) => r.url().endsWith("/api/v1/sessions"));
  await page.getByRole("button", { name: "Start recording" }).click();
  const session = (await (await created).json()) as { id: string };
  await expect(page.getByRole("timer")).toHaveText("0:02");
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/rec-${test.info().project.name}.png` });
  await page.getByRole("button", { name: "Stop" }).click();
  await expect(page.getByRole("status")).toContainText("Attempt 1 noted");

  const video = page.getByLabel("Your recording");
  const played = await video.evaluate(async (element: HTMLVideoElement) => {
    await element.play();
    return { width: element.videoWidth, duration: element.duration };
  });
  expect(played.width).toBeGreaterThan(0);
  await expect
    .poll(() => video.evaluate((element: HTMLVideoElement) => element.currentTime))
    .toBeGreaterThan(1);
  expect(played.duration).toBeGreaterThan(1);
  expect(played.duration).toBeLessThan(10);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
  );
  expect(overflow).toBe(false);
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/review-${test.info().project.name}.png`, fullPage: true });

  await page.getByRole("button", { name: "Finish practice" }).click();
  await expect(page.getByRole("heading", { name: "Practice finished" })).toBeVisible();

  // Create session, start attempt, end attempt, end session: small JSON only.
  expect(sent).toHaveLength(4);
  for (const { type, bytes } of sent) {
    expect(type).toBe("application/json");
    expect(bytes).toBeLessThan(500);
  }
  const headers = { Authorization: `Bearer ${token}` };
  const saved = await page.request.get(`/api/v1/sessions/${session.id}`, { headers });
  expect(((await saved.json()) as { status: string }).status).toBe("completed");
  await page.request.delete(`/api/v1/sessions/${session.id}`, { headers });
});
