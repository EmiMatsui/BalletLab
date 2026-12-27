/** Films made-up videos in the browser, so that no test needs a real one. */
import type { Page } from "@playwright/test";
import { drawFigure, type Other } from "./figure";

/**
 * Films a moving square, or a drawn person, so no real video is needed. The
 * person's knee bends are given as [seconds, degrees], joined by smooth movement.
 * A third value moves one leg or the heels.
 */
export type Step = [number, number, Other?];
export async function makeClip(page: Page, seconds: number, kneeBends?: Step[]) {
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

/** Each shape and back, 1.3 seconds each, starting and ending with a stand. */
export function sequence(shapes: [number, Other?][]): { seconds: number; steps: Step[] } {
  const steps: Step[] = [[0, 0], [0.5, 0]];
  shapes.forEach(([bend, other], i) => {
    const start = 0.5 + i * 1.3;
    steps.push([start + 0.55, bend, other], [start + 1.1, 0], [start + 1.3, 0]);
  });
  const seconds = 1 + shapes.length * 1.3;
  return { seconds, steps: [...steps, [seconds, 0]] };
}
export const twice = (shape: [number, Other?]) => [shape, shape];
