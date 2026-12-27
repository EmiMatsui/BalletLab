import { expect, test } from "@playwright/test";
import { screenshot, setKeepVideos, signIn } from "./support/app";
import { drawFigure } from "./support/figure";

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
