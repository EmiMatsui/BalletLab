// Checks the app's own code on a drawn 3D dancer whose movements are known exactly, seen
// from many sides, in Chrome. Run `make drawings`. It shows whether a change to the rules
// or the model made things better or worse. It says NOTHING about accuracy on real
// dancers: a drawing has no hair, folds, shadows or individual body. That is `make accuracy`.
import { chromium } from "@playwright/test";
import { drawFigure3d } from "../e2e/support/figure3d.ts";

const APP = process.env.E2E_BASE_URL ?? "http://127.0.0.1:5173";

// What is drawn, what it should be called, and the real angle where the app gives one.
const MOVES = {
  "demi-plié": { shape: { plie: 70 }, name: "plie", angle: 70 },
  "grand plié": { shape: { plie: 120, rise: 35 }, name: "plie", angle: 120 },
  "tendu side": { shape: { lift: 30, toward: 80 }, name: "tendu", angle: 30 },
  "tendu front": { shape: { lift: 30, toward: 5 }, name: "tendu", angle: 30 },
  "relevé": { shape: { rise: 50 }, name: "releve" },
  "retiré": { shape: { knee: 110, toward: 65 }, name: "retire" },
  "battement side": { shape: { lift: 70, toward: 80 }, name: "battement", angle: 70 },
  "battement front": { shape: { lift: 80, toward: 5 }, name: "battement", angle: 80 },
  "attitude": { shape: { lift: 55, knee: 85, toward: 75 }, name: null }, // not known to the app
};
const SCENES = [
  { label: "front", camera: 0 },
  { label: "front, little turnout", camera: 5, turnout: 35 },
  { label: "20°, skirt", camera: 20, skirt: true },
  { label: "-30°, dim light", camera: -30, dim: true },
  { label: "45°", camera: 45 },
  { label: "-45°, 5 m away", camera: -45, metres: 5 },
  { label: "65°, little turnout", camera: 65, turnout: 40 },
  { label: "side", camera: 90 },
  { label: "-80°, skirt", camera: -80, skirt: true },
];
const TIMES = 2; // each movement in each scene
const PAGES = 3; // at the same time

// Lower than the results when this was written, so that small differences between
// computers pass. Raise them when the app gets better.
const LEAST_FOUND = 0.65;
const MOST_WRONG = 0.05;

const up = await fetch(APP).then((r) => r.ok, () => false);
if (!up) {
  console.error(`The app is not running at ${APP}. Start it with \`make up\`.`);
  process.exit(1);
}

/** Runs in the page: draws one scene and gives back what the app found in it. */
const measure = `async (scene, moves, times) => {
  const { openLivePoses } = await import("/src/features/motion/poses.ts");
  const { findMovements } = await import("/src/features/motion/movements.ts");
  const canvas = Object.assign(document.createElement("canvas"), { width: 640, height: 480 });
  const pen = canvas.getContext("2d");
  drawFigure3d(pen, {}, scene);
  const live = await openLivePoses(canvas);
  const EVERY = 66, STAND = 6, MOVE = 20;
  const found = {};
  let clock = 1;
  for (const [move, { shape }] of Object.entries(moves)) {
    const frames = [];
    for (let i = 0; i < STAND + times * (MOVE + STAND); i++) {
      const at = i - STAND;
      const phase = at < 0 ? 0 : Math.min(MOVE, at % (MOVE + STAND));
      const share = (1 - Math.cos((2 * Math.PI * phase) / MOVE)) / 2;
      const still = ["toward"]; // a direction, not an amount
      const now = Object.entries(shape).map(([key, value]) => [key, still.includes(key) ? value : value * share]);
      drawFigure3d(pen, Object.fromEntries(now), scene);
      clock += EVERY;
      frames.push({ timestampMs: i * EVERY, landmarks: live.look(clock).landmarks });
      if (i % 4 === 0) await new Promise((done) => setTimeout(done)); // let the page breathe
    }
    found[move] = findMovements({ width: 640, height: 480, frames }).map((rep) => ({
      name: rep.movement,
      height: rep.height,
    }));
  }
  live.close();
  return found;
}`;

const browser = await chromium.launch({ channel: process.env.PW_CHANNEL ?? "chrome" });
const results = new Map();
try {
  const waiting = [...SCENES];
  await Promise.all(
    Array.from({ length: PAGES }, async () => {
      const page = await browser.newPage();
      await page.goto(APP);
      await page.addScriptTag({ content: `window.drawFigure3d = ${drawFigure3d.toString()}` });
      for (let scene = waiting.shift(); scene; scene = waiting.shift()) {
        const args = [scene, MOVES, TIMES].map((value) => JSON.stringify(value)).join(",");
        results.set(scene.label, await page.evaluate(`(${measure})(${args})`));
      }
      await page.close();
    }),
  );
} finally {
  await browser.close();
}

const totals = { shown: 0, found: 0, wrong: 0 };
const errors = { plie: [], leg: [] };
console.log("A drawn dancer, not a real one. Found of shown, with the measured angle.\n");
for (const { label } of SCENES) {
  console.log(label);
  for (const [move, { name, angle }] of Object.entries(MOVES)) {
    const reps = results.get(label)[move];
    const right = reps.filter((rep) => rep.name === name).slice(0, TIMES);
    const wrong = reps.filter((rep) => !right.includes(rep)).map((rep) => rep.name);
    if (name) {
      totals.shown += TIMES;
      totals.found += right.length;
    }
    totals.wrong += wrong.length;
    if (angle) errors[name === "plie" ? "plie" : "leg"].push(...right.map((r) => Math.abs(r.height - angle)));
    const angles = angle && right.length ? `  ${right.map((r) => `${Math.round(r.height)}°`).join(" ")} of ${angle}°` : "";
    const count = name ? `${right.length} of ${TIMES}` : "nothing to find";
    console.log(`  ${move.padEnd(16)} ${count}${angles}${wrong.length ? `  WRONG: ${wrong.join(", ")}` : ""}`);
  }
}
const middle = (values) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
const describe = (values) => `typically ${Math.round(middle(values))}°, at most ${Math.round(Math.max(...values))}°`;
console.log(`
Found ${totals.found} of ${totals.shown} movements. Given a wrong name: ${totals.wrong}.
Error of the knee bend in pliés: ${describe(errors.plie)}
Error of the leg angle: ${describe(errors.leg)}`);
if (totals.found < LEAST_FOUND * totals.shown || totals.wrong > MOST_WRONG * totals.shown) {
  console.error("\nThis is worse than when the limits in this script were set.");
  process.exit(1);
}
