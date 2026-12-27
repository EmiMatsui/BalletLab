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
  version: "2",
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
  minSinking: 0.3,
  maxFootTravel: 0.2,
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
  /** Places in pixels. A larger y is lower. */
  hip: { x: number; y: number };
  ankle: { x: number; y: number };
  /** From hip to ankle in pixels, so a bent leg is short. */
  length: number;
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
      ({ all, peak, top }) => {
        const depth = depthOf(all, top, standing);
        if (depth === null) return;
        const found: Repetition = {
          startMs: all[0].ms,
          bottomStartMs: peak[0].ms,
          bottomEndMs: last(peak).ms,
          endMs: last(all).ms,
          maxBendDeg: depth,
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

/** The deepest knee bend, or null if the legs do not move as in a plié. */
function depthOf(all: Samples<Leg[]>, top: Sample<Leg[]>, standing: number): number | null {
  const deepest = all.filter(({ ms }) => Math.abs(ms - top.ms) <= SETTINGS.smoothingMs);
  let longest = 0;
  const bends: number[] = [];
  for (const [n, before] of all[0].at.entries()) {
    const after = last(all).at[n] ?? before;
    const middle = (of: (leg: Leg) => number) => median(deepest.map((s) => of(s.at[n] ?? before)));
    const full = (straight(before) + straight(after)) / 2;
    const shown = Math.min(1, middle((leg) => leg.length) / full);
    const sinking = middle((leg) => leg.hip.y) - (before.hip.y + after.hip.y) / 2;
    if (sinking < SETTINGS.minSinking * full * (1 - shown)) return null;
    bends.push((2 * Math.acos(shown) * 180) / Math.PI);
    longest = Math.max(longest, full);
  }
  if (Math.min(...bends) < SETTINGS.minLegRatio * Math.max(...bends)) return null;
  const apart = median(deepest.map((s) => footTravel(all[0].at, s.at)));
  if (apart > SETTINGS.maxFootTravel * longest) return null;
  const depth = bends.reduce((sum, bend) => sum + bend, 0) / bends.length;
  return depth - standing >= SETTINGS.minDepth ? depth : null;
}

/** How long a nearly straight leg would look if it were quite straight. */
const straight = ({ length, bend }: Leg) => length / Math.cos((bend * Math.PI) / 360);

/** How far one foot moved away from the other, in pixels. Zero when only one leg is seen. */
function footTravel([a, b]: Leg[], [c, d]: Leg[]): number {
  if (!a || !b || !c || !d) return 0;
  return Math.hypot(
    d.ankle.x - c.ankle.x - (b.ankle.x - a.ankle.x),
    d.ankle.y - c.ankle.y - (b.ankle.y - a.ankle.y),
  );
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
    hip: { x: hip.x * width, y: hip.y * height },
    ankle: { x: ankle.x * width, y: ankle.y * height },
    length: Math.hypot((ankle.x - hip.x) * width, (ankle.y - hip.y) * height),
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
    if (a && b) both.push({ ms, value: Math.max(a.bend, b.bend), at: [a, b] });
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
