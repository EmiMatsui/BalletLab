import { expect, test } from "vitest";
import { bothLegs } from "./legs";
import { findMovements } from "./movements";
import { divideVideo, largest } from "./parts";
import { film, lift, mirrored, plie, releve, repeat, retire, type Shape } from "./testBody";

const times = (n: number, shape: Shape) => Array.from({ length: n }, () => shape);
const names = (shapes: Shape[], ms?: number) =>
  findMovements(film(repeat(shapes, ms))).map((r) => `${r.movement} ${r.side}`);
const kinds = (steps: [number, Shape][]) =>
  divideVideo(film(steps)).map((p) => `${p.kind} ${[...new Set(p.reps.map((r) => r.movement))].join("/")} ${p.reps.length}`);

test.each([
  ["plié", plie(60), "plie both"],
  ["relevé", releve(0.25), "releve both"],
  ["tendu", lift(25), "tendu left"],
  ["tendu with the other leg", mirrored(lift(25)), "tendu right"],
  ["battement", lift(80), "battement left"],
  ["battement above the hip", lift(110), "battement left"],
  ["battement with the other leg", mirrored(lift(80)), "battement right"],
  ["relevé with bent knees", releve(0.3, 25), "releve both"],
  ["deep plié with rising heels", releve(0.3, 110), "plie both"],
  ["retiré", retire(120), "retire left"],
  ["retiré with the other leg", mirrored(retire(120)), "retire right"],
])("finds each %s once, and nothing else", (_, shape, name) => {
  expect(names(times(3, shape))).toEqual([name, name, name]);
  expect(names(times(4, shape), 1000)).toEqual([name, name, name, name]);
});

test.each<[string, Shape]>([
  ["standing", {}],
  ["a small wobble", { thigh: [3, 3], knee: [5, 5] }],
  ["an attitude", lift(60, 80)],
  ["a lunge", { thigh: [30, 30], knee: [0, 0] }],
  ["one heel rising", { rise: [0.3, 0] }],
  ["a jump with pointed feet", { air: 0.6, rise: [0.4, 0.4] }],
  ["a quick jump from a bend", { air: 0.3, rise: [0.3, 0.3] }],
  ["moving sideways", { move: 1 }],
  ["heels rising while the body stays down", releve(0.15, 40)],
  ["a foot far above the other knee", { thigh: [165, 0], knee: [165, 0] }],
])("does not name %s", (_, shape) => {
  expect(names(times(3, shape))).toEqual([]);
  expect(names(times(3, shape), 900)).toEqual([]);
});

test("a développé is not a retiré or a battement", () => {
  const steps: [number, Shape][] = [[800, retire(120)], [800, lift(85)], [800, {}], [300, {}]];
  expect(findMovements(film([...steps, ...steps]))).toEqual([]);
  expect(kinds([...steps, ...steps])[0]).toBe("unclear  0");
});

test("heights and bends are measured from the dancer's own standing position", () => {
  const [tendu] = findMovements(film(repeat(times(3, lift(30, 25, 20)))));
  expect(tendu?.height).toBeCloseTo(30, -1);
  expect(Math.abs((tendu?.workingBend ?? 0) - 25)).toBeLessThan(4);
  expect(Math.abs((tendu?.supportingBend ?? 0) - 20)).toBeLessThan(4);

  const [straight] = findMovements(film(repeat(times(3, lift(80)))));
  expect(straight?.workingBend).toBeLessThan(1);
  const [bent] = findMovements(film(repeat(times(3, releve(0.3, 25)))));
  expect(Math.abs((bent?.supportingBend ?? 0) - 25)).toBeLessThan(4);
  const [foot] = findMovements(film(repeat(times(3, retire(120)))));
  expect(foot?.height).toBeGreaterThan(0.9); // the foot is at the other knee
  expect(foot?.workingBend).toBeNull(); // the bend is the movement
});

test("legs that always look a little bent are not called bent", () => {
  const poses = film(repeat(times(3, lift(30, 14, 14))), plie(14));
  const reps = findMovements(poses);
  expect(reps).toHaveLength(3);
  for (const rep of reps) {
    expect(rep.workingBend).toBeLessThan(3);
    expect(rep.supportingBend).toBeLessThan(3);
  }
});

/** Turns the left leg towards the camera, so that this share of its sideways reach shows. */
function turned(shape: Shape, shown: number) {
  const poses = film(repeat(times(3, shape)));
  for (const { landmarks } of poses.frames) {
    const hip = landmarks?.[23]?.x ?? 0;
    for (const id of [25, 27, 31]) {
      const mark = landmarks?.[id];
      if (mark) mark.x = hip + (mark.x - hip) * shown;
    }
  }
  return findMovements(poses);
}

test("a leg that points partly at the camera gets its real height and name", () => {
  // In the picture this battement of 60 degrees looks like a tendu of 38.
  for (const shown of [1, 0.7, 0.45]) {
    const reps = turned(lift(60), shown);
    expect(reps.map((r) => r.movement)).toEqual(["battement", "battement", "battement"]);
    expect(Math.abs((reps[0]?.height ?? 0) - 60)).toBeLessThan(3);
  }
});

test("a leg that points mostly at the camera gets no name", () => {
  expect(turned(lift(60), 0.3)).toEqual([]); // it looks like a tendu of 27 degrees
  expect(turned(lift(80), 0.4)).toEqual([]);
});

test("only the wanted movement is looked for", () => {
  const poses = film(repeat([plie(60), lift(25), releve(0.25)]));
  expect(findMovements(poses, ["tendu"]).map((r) => r.movement)).toEqual(["tendu"]);
});

test("without both legs or feet nothing is measured", () => {
  const hide = (ids: number[]) => {
    const poses = film(repeat(times(3, releve(0.25))));
    for (const { landmarks } of poses.frames) {
      for (const id of ids) if (landmarks?.[id]) landmarks[id].visibility = 0.2;
    }
    return poses;
  };
  expect(bothLegs(hide([]))).toBe(1);
  expect(findMovements(hide([31]))).toEqual([]);
  expect(bothLegs(hide([28]))).toBe(0);
  expect(findMovements(hide([28]))).toEqual([]);
  const empty = { width: 10, height: 10, frames: [] };
  expect([findMovements(empty), divideVideo(empty), bothLegs(empty)]).toEqual([[], [], 0]);
});

test("a video is divided into parts, and unknown steps are not forced into one", () => {
  expect(
    kinds([
      ...repeat(times(3, plie(60))),
      ...repeat([lift(25), mirrored(lift(25)), lift(25)]),
      ...repeat(times(3, lift(60, 80))),
      ...repeat(times(2, releve(0.25))),
    ]),
  ).toEqual(["movement plie 3", "movement tendu 3", "unclear  0", "movement releve 2"]);
  expect(kinds([[2000, {}]])).toEqual([]);
});

test("two answers for the same moment are both kept, and neither is chosen", () => {
  // Rising while a leg opens is a relevé or a tendu to the rules, or both at once.
  const both: Shape = { ...lift(25), rise: [0.3, 0.3] };
  const parts = divideVideo(film(repeat([plie(60), plie(60), both])));
  expect(parts.map((p) => [p.kind, p.reps.map((r) => r.movement).sort()])).toEqual([
    ["movement", ["plie", "plie"]],
    ["unclear", ["releve", "tendu"]],
  ]);
});

test("a time in which the legs cannot be seen is reported as such", () => {
  const poses = film([...repeat(times(2, plie(60))), ...repeat(times(2, plie(60)))]);
  for (const frame of poses.frames) {
    if (frame.timestampMs > 4200 && frame.timestampMs < 6000) frame.landmarks = null;
  }
  const unseen = divideVideo(poses).filter((p) => p.kind === "unseen");
  expect(unseen).toHaveLength(1);
  expect(unseen[0]?.reps).toEqual([]);
});

test("unknown parts are described by what the legs did", () => {
  const poses = film(repeat([lift(60, 80)]));
  const [part] = divideVideo(poses);
  expect(part?.kind).toBe("unclear");
  const { bend, lift: angle } = largest(poses, part ?? { kind: "unclear", startMs: 0, endMs: 0, reps: [] });
  expect(bend).toBeCloseTo(80, -1);
  expect(angle).toBeCloseTo(60, -1);
});
