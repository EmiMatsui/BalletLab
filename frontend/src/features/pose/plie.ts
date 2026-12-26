/**
 * Finds pliés in body positions and divides each into phases.
 *
 * This is the browser's copy of backend/motion_engine/plie.py, where the
 * reasoning is explained. Both must give the same answers for the movements in
 * shared/test_fixtures/plie.json. Change them together, then run `make fixtures`.
 */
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

interface Sample {
  ms: number;
  bend: number;
  legs: Leg[];
}

/** Never empty, which the type records so that the first and last always exist. */
type Samples = [Sample, ...Sample[]];

const LEFT = [23, 25, 27] as const; // hip, knee, ankle
const RIGHT = [24, 26, 28] as const;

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
  const pieces = split(samples)
    .map(smooth)
    .filter((piece) => last(piece).ms - piece[0].ms >= SETTINGS.standingMs);
  const bends = pieces.flatMap((piece) => piece.map((sample) => sample.bend)).sort((a, b) => a - b);
  const standing = bends[Math.floor(bends.length / 20)];
  if (standing === undefined) return nothing("tracking_too_broken", legs);
  if (standing > SETTINGS.maxStandingBend) return nothing("no_standing_position", legs);

  const known: Phase[] = [];
  const repetitions: Repetition[] = [];
  for (const piece of pieces) walk(piece, standing, known, repetitions);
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
  return chosen ? split(chosen.samples).flatMap(smooth) : [];
}

function last(samples: Samples): Sample {
  return samples[samples.length - 1] ?? samples[0];
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const half = Math.floor(sorted.length / 2);
  const upper = sorted[half] ?? NaN;
  return sorted.length % 2 ? upper : ((sorted[half - 1] ?? NaN) + upper) / 2;
}

function measureLeg(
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
function chooseLegs(poses: Poses): { legs: Legs; samples: Samples } | null {
  const both: Sample[] = [];
  const left: Sample[] = [];
  const right: Sample[] = [];
  for (const frame of poses.frames) {
    const ms = frame.timestampMs;
    const a = measureLeg(frame, LEFT, poses);
    const b = measureLeg(frame, RIGHT, poses);
    if (a && b) both.push({ ms, bend: (a.bend + b.bend) / 2, legs: [a, b] });
    if (a) left.push({ ms, bend: a.bend, legs: [a] });
    if (b) right.push({ ms, bend: b.bend, legs: [b] });
  }
  const needed = Math.max(1, SETTINGS.minCoverage * poses.frames.length);
  const single: [Legs, Sample[]] = left.length >= right.length ? ["left", left] : ["right", right];
  const [legs, [first, ...rest]] = both.length >= needed ? (["both", both] as const) : single;
  return first && rest.length + 1 >= needed ? { legs, samples: [first, ...rest] } : null;
}

/** Break at long gaps. Across a short one, the real timestamps are enough. */
function split(samples: Samples): Samples[] {
  let piece: Samples = [samples[0]];
  const pieces = [piece];
  for (const sample of samples.slice(1)) {
    if (sample.ms - last(piece).ms > SETTINGS.maxGapMs) {
      piece = [sample];
      pieces.push(piece);
    } else {
      piece.push(sample);
    }
  }
  return pieces;
}

/** A median by time, so the effect is the same at every frame rate. */
function smooth(piece: Samples): Samples {
  const reach = SETTINGS.smoothingMs;
  return piece.map((sample) => ({
    ...sample,
    bend: median(
      piece
        .filter(({ ms }) => ms >= sample.ms - reach && ms <= sample.ms + reach)
        .map(({ bend }) => bend),
    ),
  })) as Samples;
}

/** Follow one piece through unknown, standing and moving. What is not added is unknown. */
function walk(piece: Samples, standing: number, known: Phase[], repetitions: Repetition[]) {
  let began: Sample | null = null; // where the current stretch of standing began
  let ready = false; // stood long enough to trust what follows
  let stood = piece[0]; // the latest sample at standing height
  let movement: Samples = [stood]; // everything since then
  for (const sample of piece) {
    if (sample !== piece[0]) movement.push(sample);
    if (sample.bend > standing + SETTINGS.returnStanding) {
      if (!ready) began = null;
      continue;
    }
    began ??= sample;
    if (ready && Math.max(...movement.map((s) => s.bend)) > standing + SETTINGS.leaveStanding) {
      known.push({ state: "ready", startMs: began.ms, endMs: stood.ms });
      began = sample;
      const found = divide(movement, standing);
      if (found) {
        repetitions.push(found);
        known.push(
          { state: "descending", startMs: found.startMs, endMs: found.bottomStartMs },
          { state: "bottom", startMs: found.bottomStartMs, endMs: found.bottomEndMs },
          { state: "ascending", startMs: found.bottomEndMs, endMs: found.endMs },
        );
      }
    }
    stood = sample;
    movement = [sample];
    ready ||= sample.ms - began.ms >= SETTINGS.standingMs;
  }
  if (ready && began) known.push({ state: "ready", startMs: began.ms, endMs: stood.ms });
}

/** Divide one movement, from standing to standing, or refuse it. */
function divide(movement: Samples, standing: number): Repetition | null {
  const bends = movement.map((sample) => sample.bend);
  const deepest = Math.max(...bends);
  const startMs = movement[0].ms;
  const endMs = last(movement).ms;
  if (deepest - standing < SETTINGS.minDepth || endMs - startMs < SETTINGS.minDurationMs) return null;

  const lowest = bends.indexOf(deepest);
  // Sinking then rising should each go one way, apart from small wobbles.
  const sinking = reversal(bends.slice(0, lowest + 1));
  const rising = reversal(bends.slice(lowest).reverse());
  if (Math.max(sinking, rising) > SETTINGS.maxReversal) return null;

  const inBottom = (bend: number) => bend >= deepest - SETTINGS.bottomBand;
  const bottom = movement.slice(bends.findIndex(inBottom), bends.findLastIndex(inBottom) + 1);
  if (movement[0].legs.length === 2) {
    const [a, b] = [0, 1].map((n) => median(bottom.map((s) => s.legs[n]?.bend ?? NaN)));
    if (Math.min(a ?? NaN, b ?? NaN) < SETTINGS.minLegRatio * Math.max(a ?? NaN, b ?? NaN)) return null;
  }
  return {
    startMs,
    bottomStartMs: bottom[0]?.ms ?? NaN,
    bottomEndMs: bottom[bottom.length - 1]?.ms ?? NaN,
    endMs,
    maxBendDeg: deepest,
    confidence: Math.min(...movement.flatMap((s) => s.legs.map((leg) => leg.visibility))),
  };
}

/** The largest drop in a series that should only rise. */
function reversal(rising: number[]): number {
  let highest = -Infinity;
  let drop = 0;
  for (const value of rising) {
    highest = Math.max(highest, value);
    drop = Math.max(drop, highest - value);
  }
  return drop;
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
