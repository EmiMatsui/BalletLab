import { execFile } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { promisify } from "node:util";
import { expect, test } from "@playwright/test";
import { makeClip } from "./support/clips";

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
