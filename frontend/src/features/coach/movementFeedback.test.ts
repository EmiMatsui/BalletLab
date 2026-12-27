import { expect, test } from "vitest";
import type { Rep } from "../motion/movements";
import { describeHeight, noteMovement, pickNotes } from "./movementFeedback";

const rep = (n: number, changes: Partial<Rep> = {}): Rep => ({
  movement: "tendu",
  side: "left",
  startMs: n * 2000,
  peakStartMs: n * 2000 + 400,
  peakEndMs: n * 2000 + 600,
  endMs: n * 2000 + 1000,
  height: 25,
  workingBend: 2,
  supportingBend: 2,
  ...changes,
});
const reps = (heights: number[], changes: Partial<Rep> = {}) =>
  heights.map((height, n) => rep(n, { height, ...changes }));
const focuses = (all: Rep[]) => noteMovement(all).filter((n) => n.kind === "focus");
const texts = (all: Rep[]) => focuses(all).map((n) => n.text);

test("even repetitions are called steady, and nothing is criticized", () => {
  const notes = noteMovement(reps([25, 26, 25, 24]));
  expect(notes.map((n) => [n.finding, n.kind])).toEqual([
    ["same_height", "steady"],
    ["tempo", "steady"],
    ["working_knee", "steady"],
    ["supporting_knee", "steady"],
  ]);
  expect(notes.every((n) => n.suggestion === "")).toBe(true);
});

test("too few repetitions say nothing about evenness", () => {
  expect(noteMovement([])).toEqual([]);
  expect(noteMovement(reps([10, 40]))).toEqual([]);
  // Two on each side are not four of the same. The knees can be counted together.
  const both = noteMovement([...reps([10, 40]), ...reps([10, 40], { side: "right" })]);
  expect(both.map((n) => n.finding)).toEqual(["working_knee", "supporting_knee"]);
});

test("getting lower is not also reported as uneven", () => {
  const [note, ...others] = focuses(reps([38, 34, 30, 26, 22, 18]));
  expect(others).toEqual([]);
  expect(note).toMatchObject({ finding: "keep_height", side: "left", amount: 15, unit: "degrees", count: 6 });
  expect(note?.text).toBe("On your left leg, your last tendus were about 15° lower than your first.");
  expect(note?.examples).toEqual([0, 10_000]);
});

test("getting higher is a change, and is not called steady", () => {
  expect(noteMovement(reps([18, 22, 26])).map((n) => n.finding)).not.toContain("keep_height");
  expect(texts(reps([18, 22, 30]))).toEqual([
    "On your left leg, your highest tendu was about 10° higher than your lowest.",
  ]);
});

test("the differences are described in the unit of the movement", () => {
  const retire = reps([1, 0.6, 1], { movement: "retire", workingBend: null });
  expect(texts(retire)).toEqual([
    "On your left leg, your highest retiré was about 40% of your lower leg higher than your lowest.",
  ]);
  const releve = reps([0.2, 0.1, 0.2], { movement: "releve", side: "both", workingBend: null });
  expect(texts(releve)).toEqual(["Your highest relevé was about 50% of your usual rise higher than your lowest."]);
  expect(releve.map((r) => describeHeight(r, releve))).toEqual([
    "100%",
    "50%",
    "100%",
  ]);
  expect(describeHeight(rep(0, { height: 23 }), [])).toBe("25°");
});

test("uneven tempo names the slowest and the quickest", () => {
  const all = reps([25, 25, 25]);
  all[1] = rep(1, { endMs: 3800 });
  const [note] = focuses(all);
  expect(note).toMatchObject({ finding: "tempo", amount: 80, unit: "percent", examples: [2000, 0] });
  expect(note?.text).toContain("slowest tendu took 1.8 s and your quickest 1.0 s");
});

test("the sides are compared only with enough on each, and the camera is mentioned", () => {
  const left = reps([45, 45, 45]);
  expect(focuses([...left, ...reps([30, 30], { side: "right" })])).toEqual([]);
  const [note] = focuses([...left, ...reps([30, 30, 30], { side: "right" })]);
  expect(note).toMatchObject({ finding: "sides", side: "left", amount: 15 });
  expect(note?.text).toContain("camera");
  expect(focuses([...left, ...reps([41, 41, 41], { side: "right" })])).toEqual([]);
});

test("a knee is mentioned if it bent more than standing, in at least half and twice", () => {
  const bent = (bends: number[]) => bends.map((workingBend, n) => rep(n, { workingBend }));
  expect(focuses(bent([30]))).toEqual([]);
  expect(focuses(bent([30, 2, 2, 2]))).toEqual([]);
  expect(focuses(bent([30, 14, 14]))).toEqual([]);
  const [note] = focuses(bent([24, 26, 2, 2]));
  expect(note).toMatchObject({ finding: "working_knee", amount: 25, count: 2, examples: [2400] });
  expect(note?.text).toBe(
    "In 2 of 4 tendus, the knee of your lifted leg bent about 25° more at the highest point than when you stand.",
  );
  // Whether it should be straight depends on the exercise.
  expect(note?.suggestion).toMatch(/^If your exercise asks for a straight knee/);
});

test("the same difference on both legs is said once, for the clearer one", () => {
  const all = [...reps([25, 35, 25]), ...reps([25, 45, 25], { side: "right" })];
  const notes = noteMovement(all).filter((n) => n.finding === "same_height");
  expect(notes).toHaveLength(1);
  expect(notes[0]).toMatchObject({ side: "right", amount: 20 });
  // One steady leg is not praised when the other varied.
  const mixed = noteMovement([...reps([25, 25, 25]), ...reps([25, 45, 25], { side: "right" })]);
  expect(mixed.filter((n) => n.finding === "same_height").map((n) => n.kind)).toEqual(["focus"]);
});

test("pliés use the same rules as on the practice page", () => {
  const plies = reps([80, 45, 80], { movement: "plie", side: "both", workingBend: null, supportingBend: null });
  expect(texts(plies)).toEqual(["Your deepest plié bent about 35° more than your shallowest."]);
  expect(focuses(plies)[0]).toMatchObject({ finding: "same_height", amount: 35, unit: "degrees" });
});

test("every amount can be sent, and only a few things are shown", () => {
  const all = [
    ...reps([60, 40, 20], { movement: "battement", workingBend: 33, supportingBend: 21 }),
    ...reps([95, 90, 85], { movement: "battement", side: "right", workingBend: 33 }),
  ];
  const notes = noteMovement(all);
  for (const { amount, severity } of notes) {
    expect(amount % 5).toBe(0);
    expect(amount).toBeGreaterThanOrEqual(0);
    expect(severity).toBeLessThanOrEqual(1);
  }
  const shown = pickNotes(notes);
  expect(shown.focuses.length).toBeLessThanOrEqual(2);
  expect(shown.focuses[0]?.severity).toBe(Math.max(...notes.map((n) => n.severity)));
});
