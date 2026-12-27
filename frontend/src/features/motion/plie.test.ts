import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { analysePlie, SETTINGS } from "./plie";
import type { Landmark, Poses } from "./poses";

type Marks = Record<string, [number, number, number]>;
interface Case {
  name: string;
  width: number;
  height: number;
  frames: [number, Marks][];
  answer: {
    problem: string | null;
    legs: string | null;
    standing_bend_deg: number | null;
    phases: [string, number, number][];
    repetitions: Record<string, number>[];
  };
}

const fixture = JSON.parse(readFileSync("../shared/test_fixtures/plie.json", "utf8")) as {
  settings: Record<string, unknown>;
  cases: Case[];
};

const camel = (name: string) => name.replace(/_(.)/g, (_, letter: string) => letter.toUpperCase());
const renamed = <T>(values: Record<string, T>) =>
  Object.fromEntries(Object.entries(values).map(([name, value]) => [camel(name), value]));

function posesFrom({ width, height, frames }: Case): Poses {
  return {
    width,
    height,
    frames: frames.map(([timestampMs, marks]) => {
      const landmarks: Landmark[] = [];
      for (const [id, [x, y, visibility]] of Object.entries(marks)) {
        landmarks[Number(id)] = { x, y, visibility };
      }
      return { timestampMs, landmarks: landmarks.length ? landmarks : null };
    }),
  };
}

test("the settings are the same as in Python", () => {
  expect(SETTINGS).toEqual(renamed(fixture.settings));
});

test.each(fixture.cases.map((example) => [example.name, example] as const))(
  "gives the same answer as Python: %s",
  (_, example) => {
    const { answer } = example;
    const result = analysePlie(posesFrom(example));
    expect([result.problem, result.legs]).toEqual([answer.problem, answer.legs]);
    if (answer.standing_bend_deg === null) expect(result.standingBendDeg).toBeNull();
    else expect(result.standingBendDeg).toBeCloseTo(answer.standing_bend_deg, 6);
    expect(result.phases.map((p) => [p.state, p.startMs, p.endMs])).toEqual(answer.phases);
    expect(result.repetitions).toHaveLength(answer.repetitions.length);
    answer.repetitions.forEach((expected, i) => {
      const { maxBendDeg, ...rest } = renamed(expected);
      expect(result.repetitions[i]).toEqual({ ...rest, maxBendDeg: expect.closeTo(maxBendDeg ?? NaN, 6) });
    });
  },
);

test("frame times must increase", () => {
  const frame = { timestampMs: 5, landmarks: null };
  expect(() => analysePlie({ width: 1, height: 1, frames: [frame, frame] })).toThrow("increase");
});
