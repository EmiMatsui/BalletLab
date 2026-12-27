import { expect, test } from "@playwright/test";
import { expectNoSideScroll, headersFor, screenshot, setKeepVideos, signIn } from "./support/app";
import { makeClip } from "./support/clips";

test("body positions are found on the device, and nobody is invented", async ({ page }) => {
  test.setTimeout(120_000);
  await setKeepVideos(page, false);
  const contacted = new Set<string>();
  page.on("request", (request) => {
    if (request.url().startsWith("http")) contacted.add(new URL(request.url()).origin);
  });
  await signIn(page);
  const file = page.getByLabel("Choose a video from this device");
  await expect(file).toBeEnabled();
  await file.setInputFiles(await makeClip(page, 2, [[0, 60]]));
  await expect(page.getByText("Attempt 1 noted, without its video.")).toBeVisible();
  const sent: string[] = [];
  page.on("request", (request) => {
    if (request.method() !== "GET") sent.push(request.url());
  });
  await page.getByRole("button", { name: "Find my pliés" }).click();
  await expect(page.getByText(/A body was found in (9\d|100)% of the video/)).toBeVisible({
    timeout: 40_000,
  });
  await screenshot(page, "poses");

  // The drawn knees are bent by exactly 60 degrees.
  const joint = async (id: number) => {
    const circle = page.locator(`[data-joint="${id}"]`);
    return [Number(await circle.getAttribute("cx")), Number(await circle.getAttribute("cy"))] as const;
  };
  for (const [hipId, kneeId, ankleId] of [[23, 25, 27], [24, 26, 28]] as const) {
    const [hip, knee, ankle] = [await joint(hipId), await joint(kneeId), await joint(ankleId)];
    const direction = (to: readonly [number, number]) => Math.atan2(to[1] - knee[1], to[0] - knee[0]);
    const angle = Math.abs(((direction(hip) - direction(ankle)) * 180) / Math.PI);
    const bend = 180 - Math.min(angle, 360 - angle);
    expect(Math.abs(bend - 60)).toBeLessThan(10);
  }

  // The same place in the picture and on the screen: the drawing lies on the video.
  const boxes = await page.evaluate(() =>
    [".stage video", ".stage svg"].map((selector) => {
      const { x, y, width, height } = document.querySelector(selector)?.getBoundingClientRect() ?? {};
      return [x, y, width, height].map((n) => Math.round(n ?? -1));
    }),
  );
  expect(boxes[1]).toEqual(boxes[0]);
  // Always bent, so there is no standing position to measure from.
  await expect(page.getByRole("heading", { name: "Pliés were not measured" })).toBeVisible();

  await page.getByRole("button", { name: "Another attempt" }).click();
  await file.setInputFiles(await makeClip(page, 1));
  await page.getByRole("button", { name: "Find my pliés" }).click();
  await expect(page.getByText("Nobody was found in this video.")).toBeVisible({ timeout: 40_000 });
  await expect(page.locator(".stage svg")).toHaveCount(0);

  const expected = /\/sessions\/[^/]+\/attempts$|\/attempts\/[^/]+$/; // starting and ending attempts
  expect(sent.filter((url) => !expected.test(url))).toEqual([]);
  expect([...contacted]).toEqual([new URL(page.url()).origin]);
  const blocked = await page.evaluate(() =>
    fetch("https://example.com/").then(() => false, () => true),
  );
  expect(blocked).toBe(true);
});

test("pliés are counted and measured in a filmed drawing", async ({ page }) => {
  test.setTimeout(120_000);
  await setKeepVideos(page, false);
  await signIn(page);
  const file = page.getByLabel("Choose a video from this device");
  await expect(file).toBeEnabled();
  // Stand, one plié to 60 degrees, stand, a slower one to 90, stand.
  const clip = await makeClip(page, 8, [
    [0, 5], [1, 5], [2, 60], [3, 5], [4, 5], [5.5, 90], [7, 5], [8, 5],
  ]);
  await file.setInputFiles(clip);
  await page.getByRole("button", { name: "Find my pliés" }).click();
  await expect(page.getByRole("heading", { name: "2 pliés found" })).toBeVisible({ timeout: 45_000 });
  const rows = await page.getByRole("table").locator("tbody tr").all();
  const numbers = await Promise.all(
    rows.map(async (row) => (await row.getByRole("cell").allTextContents()).map(parseFloat)),
  );
  const [first = [], second = []] = numbers;
  expect(Math.abs((first[0] ?? 0) - 60)).toBeLessThanOrEqual(10);
  expect(Math.abs((second[0] ?? 0) - 90)).toBeLessThanOrEqual(10);
  // The slower plié took longer both ways.
  expect(second[1]).toBeGreaterThan(first[1] ?? NaN);
  expect(second[3]).toBeGreaterThan(first[3] ?? NaN);
  await screenshot(page, "plies");
  await expectNoSideScroll(page);
});

test("measurements are saved only after opting in, then shown as progress", async ({ page }) => {
  test.setTimeout(240_000);
  await setKeepVideos(page, false);
  await page.request.delete("/api/v1/analysis-runs", { headers: headersFor() });
  const saved: string[] = [];
  page.on("request", (request) => {
    if (request.url().endsWith("/analysis-runs")) saved.push(request.postData() ?? "");
  });
  await signIn(page);
  const file = page.getByLabel("Choose a video from this device");
  await expect(file).toBeEnabled();
  // Four pliés, the second much shallower.
  const clip = await makeClip(page, 9, [
    [0, 5], [0.8, 5], [1.7, 80], [2.6, 5], [3, 5], [3.7, 45], [4.4, 5], [4.8, 5], [5.7, 80],
    [6.6, 5], [7, 5], [7.8, 80], [8.6, 5], [9, 5],
  ]);
  const find = async () => {
    await page.getByRole("button", { name: "Find my pliés" }).click();
    await expect(page.getByRole("heading", { name: "4 pliés found" })).toBeVisible({ timeout: 45_000 });
  };
  await file.setInputFiles(clip);
  await find();
  await expect(page.getByText("Your measurements are not saved.")).toBeVisible();
  await expect(page.getByRole("region", { name: "Feedback" })).toContainText("Try next: the same depth every time");
  await screenshot(page, "feedback");
  await page.getByRole("button", { name: "Watch plié 2: the same depth every time" }).click();
  await expect
    .poll(() => page.getByLabel("Your video").evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeGreaterThan(2.5);
  expect(saved).toEqual([]);

  await page.getByRole("button", { name: "Another attempt" }).click();
  await page.getByLabel(/Save my plié measurements/).click();
  await expect(page.getByLabel(/Save my plié measurements/)).toBeChecked();
  await file.setInputFiles(clip);
  await find();
  await expect(page.getByText(/Your measurements are saved/)).toBeVisible();
  await expect(page.getByText("Compared with your last measured attempt:")).toBeVisible();
  // In development, React runs each effect twice, so the same result may be sent twice.
  // The server must keep it once, which the Progress page shows below.
  expect(new Set(saved).size).toBe(1);
  expect(saved[0]?.length).toBeLessThan(1000); // numbers, not body positions
  expect(Object.keys(JSON.parse(saved[0] ?? "{}") as object).sort()).toEqual([
    "engine_version", "legs", "model_version", "repetitions",
  ]);
  await page.getByRole("button", { name: "Finish practice" }).click();
  await expect(page.getByRole("heading", { name: "Practice finished" })).toBeVisible();

  await page.getByRole("link", { name: "Progress", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "What to work on next: the same depth every time" }),
  ).toBeVisible();
  await expect(page.getByText("This is an early guess")).toBeVisible();
  await expect(page.getByText("1 measured attempt on 1 day.")).toBeVisible();
  await screenshot(page, "progress");
  await page.getByRole("list").getByRole("link", { name: /attempt 2/ }).click();
  await expect(page.getByRole("heading", { name: "4 pliés found" })).toBeVisible();
  await screenshot(page, "saved");

  await page.getByRole("link", { name: "Progress", exact: true }).click();
  await page.getByRole("link", { name: "Practice this" }).click();
  await expect(page.getByLabel("What do you want to work on? (optional)")).toHaveValue("Make every plié the same depth");
  await page.getByRole("link", { name: "Settings" }).click();
  await page.getByRole("button", { name: "Delete all my measurements" }).click();
  await page.getByRole("button", { name: "Yes, delete" }).click();
  await expect(page.getByText("Your measurements were deleted.")).toBeVisible();
  await page.getByRole("link", { name: "Progress", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Where to start" })).toBeVisible();
  await setKeepVideos(page, false);
});

test("a browser without WebGL is told why no body positions are found", async ({ page }) => {
  await setKeepVideos(page, false);
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, ...args: unknown[]) {
      if (String(args[0]).startsWith("webgl")) return null;
      return Reflect.apply(original, this, args) as null;
    } as typeof original;
  });
  await signIn(page);
  const file = page.getByLabel("Choose a video from this device");
  await expect(file).toBeEnabled();
  await file.setInputFiles(await makeClip(page, 1));
  await page.getByRole("button", { name: "Find my pliés" }).click();
  await expect(page.getByRole("alert")).toContainText("This needs WebGL");
  await expect(page.getByLabel("Your video")).toBeVisible();
});
