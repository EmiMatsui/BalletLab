import { expect, test } from "@playwright/test";
import { expectNoSideScroll, headersFor, screenshot, setKeepVideos, signIn } from "./support/app";
import { makeClip } from "./support/clips";

test("blocked camera is explained", async ({ page }) => {
  await signIn(page);
  await page.getByRole("button", { name: "Turn on camera" }).click();
  await expect(page.getByRole("alert")).toContainText("Camera access is blocked");
});

test("records with the camera, plays it back, and uploads no video", async ({ page, context }) => {
  await context.grantPermissions(["camera"]);
  await setKeepVideos(page, false);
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
  await page.getByRole("button", { name: "Stop" }).click();
  await expect(page.getByRole("status")).toContainText("Attempt 1 noted, without its video.");

  const video = page.getByLabel("Your video");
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
  await expectNoSideScroll(page);

  await page.getByRole("button", { name: "Finish practice" }).click();
  await expect(page.getByRole("heading", { name: "Practice finished" })).toBeVisible();

  // Create session, start attempt, end attempt, end session: small JSON only.
  expect(sent).toHaveLength(4);
  for (const { type, bytes } of sent) {
    expect(type).toBe("application/json");
    expect(bytes).toBeLessThan(500);
  }
  const saved = await page.request.get(`/api/v1/sessions/${session.id}`, { headers: headersFor() });
  expect(((await saved.json()) as { status: string }).status).toBe("completed");
});

test("a chosen video is sent only after opting in", async ({ page }) => {
  await setKeepVideos(page, false);
  const uploads: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/assets")) uploads.push(request.method());
  });
  await signIn(page);
  const file = page.getByLabel("Choose a video from this device");
  await expect(file).toBeEnabled();
  await screenshot(page, "setup");

  await file.setInputFiles({ name: "fake.mp4", mimeType: "video/mp4", buffer: Buffer.from("no") });
  await expect(page.getByRole("alert")).toContainText("cannot play that video");

  const clip = await makeClip(page, 2);
  await file.setInputFiles(clip);
  await expect(page.getByText("Attempt 1 noted, without its video.")).toBeVisible();
  expect(uploads).toEqual([]);

  await page.getByRole("button", { name: "Another attempt" }).click();
  await page.getByLabel(/Keep my videos/).click(); // shows as on once the server confirms
  await expect(page.getByLabel(/Keep my videos/)).toBeChecked();
  await expect(page.getByText(/are sent to the server/)).toBeVisible();
  const sent = page.waitForResponse((r) => r.request().method() === "PUT");
  await file.setInputFiles(clip);
  const asset = (await (await sent).json()) as { id: string; duration_ms: number };
  await expect(page.getByText("Your video is kept on the server.")).toBeVisible();
  await screenshot(page, "kept");
  expect(asset.duration_ms).toBeGreaterThan(1000);
  expect(asset.duration_ms).toBeLessThan(4000);
  const kept = await page.request.get(`/api/v1/assets/${asset.id}/content`, {
    headers: headersFor(),
  });
  expect((await kept.body()).equals(clip.buffer)).toBe(true);

  await page.getByRole("button", { name: "Finish practice" }).click();
  await expect(page.getByRole("heading", { name: "Practice finished" })).toBeVisible();
  await setKeepVideos(page, false);

  // The kept video can be found again later.
  await page.getByRole("link", { name: "See past sessions" }).click();
  const newest = page.getByRole("list", { name: /Sessions/ }).getByRole("listitem").first();
  await expect(newest).toContainText("Finished · 2 attempts · 1 kept video");
  await screenshot(page, "sessions");
  await newest.getByRole("link").click();
  await page.getByRole("button", { name: "Watch video" }).click();
  const again = page.getByLabel("Kept video");
  await expect
    .poll(() => again.evaluate((element: HTMLVideoElement) => element.videoWidth))
    .toBe(320);
  await page.getByRole("button", { name: "Delete session" }).click();
  await expect(page.getByText(/2 attempts and 1 kept video will be deleted/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Cancel" })).toBeFocused();
  await screenshot(page, "session");
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(again).toBeVisible();
});

test("a lost answer does not create a second session", async ({ page }) => {
  await setKeepVideos(page, false);
  const keys: (string | undefined)[] = [];
  await page.route("**/api/v1/sessions", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    keys.push(route.request().headers()["idempotency-key"]);
    if (keys.length > 1) return route.continue();
    // The server creates the session, but the browser never hears about it.
    expect((await route.fetch()).status()).toBe(201);
    return route.abort("connectionreset");
  });
  await signIn(page);
  const goal = `Lost answer ${Date.now()}`;
  await page.getByLabel(/work on/).fill(goal);
  const file = page.getByLabel("Choose a video from this device");
  await expect(file).toBeEnabled();
  const clip = await makeClip(page, 1);
  await file.setInputFiles(clip);
  await expect(page.getByRole("alert")).toContainText("Could not reach the server.");
  await file.setInputFiles(clip);
  await expect(page.getByText("Attempt 1 noted, without its video.")).toBeVisible();
  await page.getByRole("button", { name: "Finish practice" }).click();
  await expect(page.getByRole("heading", { name: "Practice finished" })).toBeVisible();

  expect(keys).toHaveLength(2);
  expect(keys[1]).toBe(keys[0]);
  const list = await page.request.get("/api/v1/sessions", { headers: headersFor() });
  const { items } = (await list.json()) as { items: { goal: string | null; status: string }[] };
  expect(items.filter((s) => s.goal === goal).map((s) => s.status)).toEqual(["completed"]);
});

for (const next of ["try again", "finish"]) {
  test(`a lost answer to starting an attempt does not block practice: ${next}`, async ({ page }) => {
    await setKeepVideos(page, false);
    let lost = false;
    await page.route("**/api/v1/sessions/*/attempts", async (route) => {
      if (lost || route.request().method() !== "POST") return route.continue();
      lost = true;
      // The server starts the attempt, but the browser never hears about it.
      expect((await route.fetch()).status()).toBe(201);
      return route.abort("connectionreset");
    });
    await signIn(page);
    const goal = `Lost attempt ${Date.now()}`;
    await page.getByLabel(/work on/).fill(goal);
    const file = page.getByLabel("Choose a video from this device");
    await expect(file).toBeEnabled();
    const clip = await makeClip(page, 1);
    await file.setInputFiles(clip);
    await expect(page.getByRole("alert")).toContainText("Could not reach the server.");
    if (next === "try again") {
      await file.setInputFiles(clip);
      await expect(page.getByText("Attempt 1 noted, without its video.")).toBeVisible();
    }
    await page.getByRole("button", { name: "Finish practice" }).click();
    await expect(page.getByRole("heading", { name: "Practice finished" })).toBeVisible();

    const list = await page.request.get("/api/v1/sessions", { headers: headersFor() });
    const { items } = (await list.json()) as {
      items: { goal: string | null; status: string; attempt_count: number }[];
    };
    expect(
      items.filter((s) => s.goal === goal).map((s) => [s.status, s.attempt_count]),
    ).toEqual([["completed", next === "try again" ? 1 : 0]]);
  });
}
