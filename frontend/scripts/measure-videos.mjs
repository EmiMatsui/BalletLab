// Measures every video in FOLDER/videos with the app's own code, in Chrome, and
// writes FOLDER/measured.json. Part of `make accuracy`; see docs/accuracy-check.md.
// The videos stay on this computer: the page may contact only the local app.
import { readdir, stat, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { chromium } from "@playwright/test";

const TYPES = /\.(mp4|mov|m4v|webm)$/i; // the same as in accuracy.py
const APP = process.env.E2E_BASE_URL ?? "http://127.0.0.1:5173";
const MAX_SECONDS = 60; // as in the app

const [folder] = process.argv.slice(2);
if (!folder) throw new Error("Which folder?");
const videos = resolve(folder, "videos");
const files = (await readdir(videos)).filter((f) => TYPES.test(f) && !f.startsWith(".")).sort();

const up = await fetch(APP).then((r) => r.ok, () => false);
if (!up) {
  console.error(`The app is not running at ${APP}. Start it with \`make up\`.`);
  process.exit(1);
}

// Chrome, because Playwright's own browser cannot read most phone videos.
const browser = await chromium.launch({ channel: process.env.PW_CHANNEL ?? "chrome" });
try {
  const context = await browser.newContext();
  const outside = (url) => url.protocol.startsWith("http") && url.origin !== new URL(APP).origin;
  await context.route(outside, (route) => route.abort());

  const measured = [];
  let versions;
  for (const [i, file] of files.entries()) {
    const page = await context.newPage();
    await page.goto(APP);
    await page.evaluate(() => {
      document.body.innerHTML = '<input type="file">';
    });
    await page.setInputFiles("input", join(videos, file));
    // Text, so that no build tool rewrites the imports. The app's server provides them.
    const { versions: used, ...result } = await page.evaluate(`(async () => {
      const { findPoses, POSE_MODEL, PoseError } = await import("/src/features/motion/poses.ts");
      const { analysePlie, SETTINGS, unrecognizedMs } = await import("/src/features/motion/plie.ts");
      const versions = { engine_version: SETTINGS.version, model_version: POSE_MODEL };
      const nothing = { legs: null, repetitions: [], longest_gap_ms: 0, lost_ms: 0 };
      const url = URL.createObjectURL(document.querySelector("input").files[0]);
      try {
        const poses = await findPoses(url, ${MAX_SECONDS}, new AbortController().signal, () => {});
        const times = poses.frames.map((frame) => frame.timestampMs);
        const analysis = analysePlie(poses);
        return {
          versions,
          problem: analysis.problem,
          legs: analysis.legs,
          repetitions: analysis.repetitions,
          longest_gap_ms: Math.max(0, ...times.slice(1).map((ms, i) => ms - times[i])),
          lost_ms: unrecognizedMs(analysis),
        };
      } catch (error) {
        // The app explains these to the dancer. Anything else is a bug and stops the check.
        if (!(error instanceof PoseError)) throw error;
        return { versions, ...nothing, problem: error.message };
      }
    })()`);
    await page.close();
    versions = used;
    const { size } = await stat(join(videos, file));
    measured.push({ file, size_bytes: size, ...result });
    // No counts here: they belong in the report, next to the ones made by hand.
    console.log(`Measured ${i + 1} of ${files.length}: ${file}`);
  }
  const about = {
    measured_at: new Date().toISOString().slice(0, 16).replace("T", " ") + " UTC",
    browser: `Chrome ${browser.version()}`,
    ...versions,
  };
  const output = JSON.stringify({ ...about, videos: measured }, null, 2);
  await writeFile(resolve(folder, "measured.json"), output);
} finally {
  await browser.close();
}
