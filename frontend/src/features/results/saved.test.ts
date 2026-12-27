import { expect, test } from "vitest";
import packageFile from "../../../package.json";
import { type PlieAnalysis, SETTINGS } from "../motion/plie";
import { POSE_MODEL } from "../motion/poses";
import { toResult } from "./saved";

const analysis: PlieAnalysis = {
  problem: null,
  legs: "both",
  standingBendDeg: 5,
  phases: [{ state: "ready", startMs: 0, endMs: 1000 }],
  repetitions: [
    { startMs: 1000.4, bottomStartMs: 1840.6, bottomEndMs: 2000, endMs: 3100, maxBendDeg: 58.24, confidence: 0.9 },
  ],
};

test("only what the dancer agreed to is sent", () => {
  expect(toResult(analysis)).toEqual({
    engine_version: SETTINGS.version,
    model_version: POSE_MODEL,
    legs: "both",
    repetitions: [
      { start_ms: 1000, bottom_start_ms: 1841, bottom_end_ms: 2000, end_ms: 3100, max_bend_deg: 58.2 },
    ],
  });
  expect(toResult({ ...analysis, repetitions: [] })?.repetitions).toEqual([]);
  expect(toResult({ ...analysis, problem: "legs_not_visible" })).toBeNull();
});

test("the saved model name follows the library", () => {
  expect(POSE_MODEL).toContain(packageFile.dependencies["@mediapipe/tasks-vision"]);
});
