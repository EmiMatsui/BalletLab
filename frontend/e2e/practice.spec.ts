import { execFile } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { promisify } from "node:util";
import { expect, type Page, test } from "@playwright/test";
import { drawFigure, type Other } from "./figure";

// These tests leave their sessions, and one small generated clip per run, with
// the made-up users e2e-desktop and e2e-phone.

/** One user per screen size, so tests running together do not share settings. */
function headersFor() {
  const token = process.env[`E2E_TOKEN_${test.info().project.name.toUpperCase()}`] ?? "";
  expect(token, "Run with `make e2e`, which creates test tokens").not.toBe("");
  return { Authorization: `Bearer ${token}` };
}

async function setKeepVideos(page: Page, keep: boolean) {
  const response = await page.request.patch("/api/v1/users/me/profile", {
    headers: headersFor(),
    data: { keep_raw_video: keep, keep_derived_data: false, spoken_cues: false },
  });
  expect(response.status()).toBe(200);
}

async function signIn(page: Page) {
  await page.goto("/#/practice");
  const token = headersFor().Authorization.replace("Bearer ", "");
  await page.getByLabel("Local test token").fill(token);
  await page.getByRole("button", { name: "Sign in" }).click();
}

async function screenshot(page: Page, name: string) {
  const folder = process.env.SHOT;
  if (!folder) return;
  await page.screenshot({ path: `${folder}/${name}-${test.info().project.name}.png`, fullPage: true });
}

/**
 * Films a moving square, or a drawn person, so no real video is needed. The
 * person's knee bends are given as [seconds, degrees], joined by smooth movement.
 * A third value moves one leg or the heels.
 */
type Step = [number, number, Other?];
async function makeClip(page: Page, seconds: number, kneeBends?: Step[]) {
  for (let tries = 0; tries < 4; tries++) {
    const clip = await filmClip(page, seconds, kneeBends);
    // A busy computer drops pictures while filming. The app rightly refuses to count
    // across such holes, so film again. The app's own answer is never retried.
    if (!kneeBends || (await longestHole(page, clip.buffer)) < 200) return clip;
  }
  throw new Error("This computer is too busy to film a complete test clip.");
}

async function longestHole(page: Page, clip: Buffer) {
  return page.evaluate(async (base64) => {
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
    const url = URL.createObjectURL(new Blob([bytes], { type: "video/webm" }));
    const video = Object.assign(document.createElement("video"), { muted: true, src: url });
    let last = 0;
    let longest = 0;
    await new Promise<void>((resolve, reject) => {
      const next: VideoFrameRequestCallback = (_, { mediaTime }) => {
        longest = Math.max(longest, mediaTime - last);
        last = mediaTime;
        video.requestVideoFrameCallback(next);
      };
      video.requestVideoFrameCallback(next);
      video.onended = () => resolve();
      video.onerror = () => reject(new Error("The test clip cannot be played."));
      video.play().catch(reject);
    });
    URL.revokeObjectURL(url);
    return longest * 1000;
  }, clip.toString("base64"));
}

async function filmClip(page: Page, seconds: number, kneeBends?: Step[]) {
  await page.addScriptTag({ content: `window.drawFigure = ${drawFigure.toString()}` });
  const clip = await page.evaluate(async ({ length, bends }) => {
    const size = bends ? { width: 640, height: 480 } : { width: 320, height: 240 };
    const canvas = Object.assign(document.createElement("canvas"), size);
    const pen = canvas.getContext("2d");
    // The person is filmed in WebM, which does not state its length. MP4 is tested by the square.
    const types = bends ? ["video/webm"] : ["video/mp4", "video/webm"];
    const type = types.find((t) => MediaRecorder.isTypeSupported(t)) ?? "";
    const recorder = new MediaRecorder(canvas.captureStream(15), { mimeType: type });
    const parts: Blob[] = [];
    recorder.ondataavailable = (event) => parts.push(event.data);
    const stopped = new Promise((resolve) => (recorder.onstop = resolve));
    let x = 0;
    const began = performance.now();
    const timer = setInterval(() => {
      if (!pen) return;
      if (bends) {
        const now = (performance.now() - began) / 1000;
        const next = bends.findIndex(([at]) => at > now);
        const to = bends.at(next) as Step; // -1, after the end, is the last one
        const from = bends[next - 1] ?? to;
        const share = to[0] > from[0] ? (now - from[0]) / (to[0] - from[0]) : 1;
        const mix = (a = 0, b = 0) => a + ((b - a) * (1 - Math.cos(Math.PI * share))) / 2;
        const [a, b] = [from[2], to[2]];
        const other = (a ?? b) && {
          lift: mix(a?.lift, b?.lift),
          knee: mix(a?.knee ?? from[1], b?.knee ?? to[1]),
          rise: mix(a?.rise, b?.rise),
        };
        (window as unknown as { drawFigure: typeof drawFigure }).drawFigure(pen, mix(from[1], to[1]), other);
        return;
      }
      pen.fillStyle = "white";
      pen.fillRect(0, 0, 320, 240);
      pen.fillStyle = "black";
      pen.fillRect((x += 5) % 300, 100, 20, 40);
    }, 50);
    recorder.start();
    await new Promise((resolve) => setTimeout(resolve, length * 1000));
    recorder.stop();
    await stopped;
    clearInterval(timer);
    return { type, bytes: Array.from(new Uint8Array(await new Blob(parts).arrayBuffer())) };
  }, { length: seconds, bends: kneeBends });
  return { name: "plie", mimeType: clip.type, buffer: Buffer.from(clip.bytes) };
}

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
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
  );
  expect(overflow).toBe(false);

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
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
  );
  expect(overflow).toBe(false);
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

test("the live coach counts a drawn dancer in front of the camera", async ({ page }) => {
  test.setTimeout(150_000);
  await setKeepVideos(page, false);
  const sent: string[] = [];
  page.on("request", (request) => {
    if (request.method() !== "GET") sent.push(request.url());
  });
  await signIn(page);
  // The camera shows a drawing that does a plié every 2.4 seconds, and stands in between.
  await page.addScriptTag({ content: `window.drawFigure = ${drawFigure.toString()}` });
  await page.evaluate(() => {
    const canvas = Object.assign(document.createElement("canvas"), { width: 640, height: 480 });
    const pen = canvas.getContext("2d");
    const draw = (window as unknown as { drawFigure: typeof drawFigure }).drawFigure;
    setInterval(() => {
      const t = (performance.now() / 1000) % 2.4;
      if (pen) draw(pen, t < 1.8 ? 5 + 35 * (1 - Math.cos((2 * Math.PI * t) / 1.8)) : 5);
    }, 40);
    navigator.mediaDevices.getUserMedia = () => Promise.resolve(canvas.captureStream(25));
  });
  await page.getByLabel(/Coach me while I record/).check();
  await page.getByRole("button", { name: "Turn on camera" }).click();
  await expect(page.getByText("Getting the live coach ready…")).toBeHidden({ timeout: 40_000 });
  await expect(page.locator(".stage svg")).toBeVisible();
  await page.getByRole("button", { name: "Start recording" }).click();
  await expect(page.getByLabel(/pliés so far/)).toHaveText("3", { timeout: 30_000 });
  await screenshot(page, "live");
  await page.getByRole("button", { name: "Stop" }).click();
  await expect(page.getByText("Attempt 1 noted, without its video.")).toBeVisible();
  await expect(page.locator(".count")).toHaveCount(0);
  // Recording again with the coach on waits for it, and then counts from the first plié.
  await page.getByRole("button", { name: "Record again" }).click();
  await expect(page.getByLabel(/pliés so far/)).toHaveText("2", { timeout: 40_000 });
  await page.getByRole("button", { name: "Stop" }).click();
  await expect(page.getByText("Attempt 2 noted, without its video.")).toBeVisible();
  // Create the session, start and end two attempts, and choose nothing to save.
  expect(sent).toHaveLength(5);
  expect(sent.filter((url) => !/\/sessions(\/[^/]+\/attempts)?$|\/attempts\/[^/]+$/.test(url))).toEqual([]);
  await page.getByRole("button", { name: "Finish practice" }).click();
  await expect(page.getByRole("heading", { name: "Practice finished" })).toBeVisible();
});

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
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
  );
  expect(overflow).toBe(false);
});

/** Each shape and back, 1.3 seconds each, starting and ending with a stand. */
function sequence(shapes: [number, Other?][]): { seconds: number; steps: Step[] } {
  const steps: Step[] = [[0, 0], [0.5, 0]];
  shapes.forEach(([bend, other], i) => {
    const start = 0.5 + i * 1.3;
    steps.push([start + 0.55, bend, other], [start + 1.1, 0], [start + 1.3, 0]);
  });
  const seconds = 1 + shapes.length * 1.3;
  return { seconds, steps: [...steps, [seconds, 0]] };
}
const twice = (shape: [number, Other?]) => [shape, shape];

test("a video with several movements is reviewed part by part", async ({ page }) => {
  test.setTimeout(200_000);
  const facts: string[] = [];
  // Neither Gemini nor its key is used in tests. Only this answer is made up.
  await page.route("**/api/v1/capabilities", async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...((await response.json()) as object), coach: { explanations: true } } });
  });
  await page.route("**/api/v1/coach/explanations", async (route) => {
    facts.push(route.request().postData() ?? "");
    await route.fulfill({
      json: { summary: "A made-up answer.", plan: ["Try 3 more."], model: "fake", sent: ["A fact."] },
    });
  });
  await signIn(page);
  await page.getByRole("link", { name: "Review", exact: true }).click();
  const file = page.getByLabel("Choose a video", { exact: true });
  await expect(file).toBeEnabled();
  const sent: string[] = [];
  page.on("request", (request) => {
    if (request.method() !== "GET") sent.push(request.url());
  });
  const { seconds, steps } = sequence([
    ...twice([60]),
    [0, { lift: 38 }], [0, { lift: 20 }], [0, { lift: 38 }],
    ...twice([0, { lift: 60, knee: 80 }]), // an attitude, which the app does not know
    ...twice([25, { lift: 75, knee: 0 }]),
    ...twice([0, { rise: 0.25 }]),
    ...twice([0, { knee: 120 }]),
  ]);
  await file.setInputFiles(await makeClip(page, seconds, steps));
  await page.getByRole("button", { name: "Review this video" }).click();
  await expect(page.getByRole("heading", { name: "What happened" })).toBeVisible({ timeout: 70_000 });
  const parts = page.getByRole("list", { name: "Parts of the video" }).getByRole("heading");
  await expect(parts).toHaveText([
    "Part 1: 2 pliés", "Part 2: 3 tendus", "Part 3: not recognized",
    "Part 4: 2 grands battements", "Part 5: 2 relevés", "Part 6: 2 retirés",
  ]);
  await expect(page.getByText(/highest tendu was about (15|20)° higher than your lowest/)).toBeVisible();
  await expect(page.getByText(/In 2 of 2 grands battements, your supporting knee bent about (20|25)° more/)).toBeVisible();
  await screenshot(page, "review");
  const width = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
  expect(width[0]).toBe(width[1]);

  await page.getByRole("button", { name: "Watch part 4" }).click();
  await expect
    .poll(() => page.getByLabel("Your video").evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeGreaterThan(9);
  expect(sent).toEqual([]);

  await page.getByRole("button", { name: "Explain this with Gemini" }).click();
  await screenshot(page, "agree");
  await expect(page.getByRole("button", { name: "Send to Gemini" })).toBeDisabled();
  expect(sent).toEqual([]);
  await page.getByLabel(/I am 18 or older/).check();
  await page.getByRole("button", { name: "Send to Gemini" }).click();
  await expect(page.getByText("A made-up answer.")).toBeVisible();
  await screenshot(page, "gemini");
  expect(sent).toHaveLength(1);
  // The real server would accept exactly this. Without a key, it stops after checking it.
  await page.unroute("**/api/v1/coach/explanations");
  const real = await page.request.post("/api/v1/coach/explanations", {
    headers: headersFor(),
    data: JSON.parse(facts[0] ?? "{}") as object,
  });
  expect(real.status()).not.toBe(422);

  await page.getByLabel("Part 2 was").selectOption("Something else");
  await expect(page.getByRole("region", { name: "3 tendus found" })).toHaveCount(0);
});

test("tendus can be practised, with feedback but without saving", async ({ page }) => {
  test.setTimeout(120_000);
  await setKeepVideos(page, false);
  await signIn(page);
  await page.getByLabel("Which movement?").selectOption("Tendu");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Practice a tendu");
  const file = page.getByLabel("Choose a video from this device");
  await expect(file).toBeEnabled();
  await screenshot(page, "tendu-setup");
  const { seconds, steps } = sequence([...twice([0, { lift: 25, knee: 30 }]), [0, { lift: 25, knee: 30 }]]);
  await file.setInputFiles(await makeClip(page, seconds, steps));
  await page.getByRole("button", { name: "Find my tendus" }).click();
  await expect(page.getByRole("heading", { name: "3 tendus found" })).toBeVisible({ timeout: 45_000 });
  await expect(page.getByText(/In 3 of 3 tendus, the knee of your lifted leg bent about (20|25|30)° more/)).toBeVisible();
  await screenshot(page, "tendu");
  const width = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
  expect(width[0]).toBe(width[1]);
  await page.getByRole("button", { name: "Finish practice" }).click();
  await page.getByRole("link", { name: "See past sessions" }).click();
  await expect(
    page.getByRole("list", { name: /Sessions/ }).getByRole("listitem").first(),
  ).toContainText("Tendu");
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
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
  );
  expect(overflow).toBe(false);
  await page.getByRole("link", { name: "Practice" }).click();
  await expect(page.locator("#goals option")).toHaveAttribute("value", "Keep heels down");
});

test("the accuracy check measures a folder of videos with the app's code", async ({ page, baseURL }, info) => {
  test.skip(info.project.name !== "desktop", "It does not depend on the screen size.");
  test.setTimeout(150_000);
  await page.goto("/");
  const plie = await makeClip(page, 4, [[0, 5], [1, 5], [2, 60], [3, 5], [4, 5]]);
  const folder = info.outputPath("accuracy");
  await mkdir(`${folder}/videos`, { recursive: true });
  await writeFile(`${folder}/videos/one plié.webm`, plie.buffer);
  await writeFile(`${folder}/videos/broken.mp4`, "not a video");
  const { stdout } = await promisify(execFile)("node", ["scripts/measure-videos.mjs", folder], {
    // The same browser as the other tests, which may not have Chrome.
    env: { ...process.env, E2E_BASE_URL: baseURL, PW_CHANNEL: process.env.PW_CHANNEL ?? "chromium" },
  });
  expect(stdout).not.toContain("found"); // the answers are only in the report
  const { videos, model_version } = JSON.parse(await readFile(`${folder}/measured.json`, "utf8"));
  expect(model_version).toMatch(/^mediapipe/);
  expect(videos).toMatchObject([
    { file: "broken.mp4", problem: "This browser could not read the video.", repetitions: [] },
    { file: "one plié.webm", problem: null, legs: "both", size_bytes: plie.buffer.length },
  ]);
  expect(videos[1].repetitions).toHaveLength(1);
  expect(Math.abs(videos[1].repetitions[0].maxBendDeg - 60)).toBeLessThanOrEqual(10);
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
