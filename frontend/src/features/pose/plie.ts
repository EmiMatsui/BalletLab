/**
 * Finds pliés in body positions and divides each into phases.
 *
 * This is the browser's copy of backend/motion_engine/plie.py, where the
 * reasoning is explained. Both must give the same answers for the movements in
 * shared/test_fixtures/plie.json. Change them together, then run `make fixtures`.
 */
import { type CycleSettings, last, median, prepare, type Sample, type Samples, smooth, split, walk } from "./cycles";
import { isClear, MAX_GAP_MS, MIN_VISIBILITY, type PoseFrame, type Poses } from "./poses";

/** Settings for detecting movement. None of them describes a good plié. */
export const SETTINGS = {
  version: "1",
  minVisibility: MIN_VISIBILITY,
  minCoverage: 0.6,
  maxGapMs: MAX_GAP_MS,
  smoothingMs: 100,
  maxStandingBend: 30,
  standingMs: 150,
  leaveStanding: 10,
  returnStanding: 5,
  minDepth: 20,
  minDurationMs: 500,
  bottomBand: 5,
  maxReversal: 15,
  minLegRatio: 0.5,
};

export type Problem = "legs_not_visible" | "tracking_too_broken" | "no_standing_position";
export type Legs = "both" | "left" | "right";

export interface Phase {
  state: "unknown" | "ready" | "descending" | "bottom" | "ascending";
  startMs: number;
  endMs: number;
}

export interface Repetition {
  startMs: number;
  bottomStartMs: number;
  bottomEndMs: number;
  endMs: number;
  /** 0 is a straight leg. */
  maxBendDeg: number;
  confidence: number;
}

export interface PlieAnalysis {
  /** Why nothing was measured. This is different from measuring zero pliés. */
  problem: Problem | null;
  legs: Legs | null;
  standingBendDeg: number | null;
  phases: Phase[];
  repetitions: Repetition[];
}

interface Leg {
  bend: number;
  visibility: number;
}

/** The same settings, in the words of the shared calculation. */
const CYCLES: CycleSettings = {
  maxGapMs: SETTINGS.maxGapMs,
  smoothingMs: SETTINGS.smoothingMs,
  restMs: SETTINGS.standingMs,
  leave: SETTINGS.leaveStanding,
  back: SETTINGS.returnStanding,
  minHeight: SETTINGS.minDepth,
  minDurationMs: SETTINGS.minDurationMs,
  peakBand: SETTINGS.bottomBand,
  maxReversal: SETTINGS.maxReversal,
};

export const LEFT = [23, 25, 27] as const; // hip, knee, ankle
export const RIGHT = [24, 26, 28] as const;

export function analysePlie(poses: Poses): PlieAnalysis {
  const { frames } = poses;
  if (frames.some((frame, i) => frame.timestampMs <= (frames[i - 1]?.timestampMs ?? -Infinity))) {
    throw new Error("frame timestamps must increase");
  }
  const nothing = (problem: Problem, legs: Legs | null): PlieAnalysis => ({
    problem,
    legs,
    standingBendDeg: null,
    phases: [],
    repetitions: [],
  });

  const chosen = chooseLegs(poses);
  if (!chosen) return nothing("legs_not_visible", null);
  const { legs, samples } = chosen;
  const { pieces, rest: standing } = prepare(samples, CYCLES);
  if (standing === null) return nothing("tracking_too_broken", legs);
  if (standing > SETTINGS.maxStandingBend) return nothing("no_standing_position", legs);

  const known: Phase[] = [];
  const repetitions: Repetition[] = [];
  for (const piece of pieces) {
    walk(
      piece,
      standing,
      CYCLES,
      ({ all, peak, highest }) => {
        if (all[0].at.length === 2) {
          // In a plié both legs bend. In a step mostly one does.
          const [a, b] = [0, 1].map((n) => median(peak.map((s) => s.at[n]?.bend ?? NaN)));
          if (Math.min(a ?? NaN, b ?? NaN) < SETTINGS.minLegRatio * Math.max(a ?? NaN, b ?? NaN)) return;
        }
        const found: Repetition = {
          startMs: all[0].ms,
          bottomStartMs: peak[0].ms,
          bottomEndMs: last(peak).ms,
          endMs: last(all).ms,
          maxBendDeg: highest,
          confidence: Math.min(...all.flatMap((s) => s.at.map((leg) => leg.visibility))),
        };
        repetitions.push(found);
        known.push(
          { state: "descending", startMs: found.startMs, endMs: found.bottomStartMs },
          { state: "bottom", startMs: found.bottomStartMs, endMs: found.bottomEndMs },
          { state: "ascending", startMs: found.bottomEndMs, endMs: found.endMs },
        );
      },
      (startMs, endMs) => known.push({ state: "ready", startMs, endMs }),
    );
  }
  return {
    problem: null,
    legs,
    standingBendDeg: standing,
    phases: fillUnknown(known, frames),
    repetitions,
  };
}

/** To 5 degrees, because single degrees would suggest more accuracy than there is. */
export const roundDegrees = (value: number) => `${Math.round(value / 5) * 5}°`;

/**
 * The total of unknown parts long enough to hide a plié. Shorter ones are only
 * unclear edges. Not in the Python copy.
 */
export function unrecognizedMs({ phases }: PlieAnalysis): number {
  return phases
    .filter((phase) => phase.state === "unknown")
    .map((phase) => phase.endMs - phase.startMs)
    .filter((ms) => ms >= SETTINGS.minDurationMs)
    .reduce((sum, ms) => sum + ms, 0);
}

/** The smoothed knee bend at each moment it could be measured. Not in the Python copy. */
export function bendCurve(poses: Poses): { ms: number; bend: number }[] {
  const chosen = chooseLegs(poses);
  if (!chosen) return [];
  return split(chosen.samples, SETTINGS.maxGapMs)
    .flatMap((piece) => smooth(piece, SETTINGS.smoothingMs))
    .map(({ ms, value }) => ({ ms, bend: value }));
}

export function measureLeg(
  { landmarks }: PoseFrame,
  ids: typeof LEFT | typeof RIGHT,
  { width, height }: Poses,
): Leg | null {
  const [hip, knee, ankle] = [landmarks?.[ids[0]], landmarks?.[ids[1]], landmarks?.[ids[2]]];
  if (!isClear(hip) || !isClear(knee) || !isClear(ankle)) return null;
  // In pixels, because x and y are shares of different lengths.
  const thigh = [hip.x * width - knee.x * width, hip.y * height - knee.y * height] as const;
  const shin = [ankle.x * width - knee.x * width, ankle.y * height - knee.y * height] as const;
  const lengths = Math.hypot(...thigh) * Math.hypot(...shin);
  if (!(lengths > 1e-9) || !Number.isFinite(lengths)) return null;
  // Rounding can give 1.0000000000000002, for which acos is undefined.
  const cosine = Math.max(-1, Math.min(1, (thigh[0] * shin[0] + thigh[1] * shin[1]) / lengths));
  return {
    bend: 180 - (Math.acos(cosine) * 180) / Math.PI,
    visibility: Math.min(hip.visibility, knee.visibility, ankle.visibility),
  };
}

/** Use the same legs for the whole recording, or a change would look like movement. */
function chooseLegs(poses: Poses): { legs: Legs; samples: Samples<Leg[]> } | null {
  const both: Sample<Leg[]>[] = [];
  const left: Sample<Leg[]>[] = [];
  const right: Sample<Leg[]>[] = [];
  for (const frame of poses.frames) {
    const ms = frame.timestampMs;
    const a = measureLeg(frame, LEFT, poses);
    const b = measureLeg(frame, RIGHT, poses);
    if (a && b) both.push({ ms, value: (a.bend + b.bend) / 2, at: [a, b] });
    if (a) left.push({ ms, value: a.bend, at: [a] });
    if (b) right.push({ ms, value: b.bend, at: [b] });
  }
  const needed = Math.max(1, SETTINGS.minCoverage * poses.frames.length);
  const single: [Legs, Sample<Leg[]>[]] = left.length >= right.length ? ["left", left] : ["right", right];
  const [legs, [first, ...rest]] = both.length >= needed ? (["both", both] as const) : single;
  return first && rest.length + 1 >= needed ? { legs, samples: [first, ...rest] } : null;
}

/** A timeline without holes: whatever was not recognized is unknown. */
function fillUnknown(known: Phase[], frames: PoseFrame[]): Phase[] {
  const filled: Phase[] = [];
  let at = frames[0]?.timestampMs ?? 0;
  const end = frames[frames.length - 1]?.timestampMs ?? 0;
  for (const phase of known) {
    if (phase.startMs > at) filled.push({ state: "unknown", startMs: at, endMs: phase.startMs });
    if (phase.endMs > phase.startMs) filled.push(phase);
    at = phase.endMs;
  }
  if (end > at) filled.push({ state: "unknown", startMs: at, endMs: end });
  return filled;
}
