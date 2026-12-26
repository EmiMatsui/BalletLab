/**
 * The movements this app can find in body positions, as settings for one shared
 * calculation (cycles.ts). Plié keeps its own file, because the server has a copy.
 *
 * None of the numbers describes good technique. They only tell movements apart, are
 * experimental, and have been tried on drawings, not on real dancers.
 */
import { type Cycle, type CycleSettings, last, median, prepare, type Sample, type Samples, walk } from "./cycles";
import { analysePlie, LEFT, measureLeg, type PlieAnalysis, RIGHT, SETTINGS as PLIE } from "./plie";
import { isClear, MAX_GAP_MS, type PoseFrame, type Poses } from "./poses";

export const MOVEMENTS = ["plie", "releve", "tendu", "retire", "battement"] as const;
export type Movement = (typeof MOVEMENTS)[number];
/** Which leg moved. `both` for a plié or a relevé. */
export type Side = "both" | "left" | "right";

export const ENGINE_VERSION = "1";

export interface Rep {
  movement: Movement;
  side: Side;
  startMs: number;
  peakStartMs: number;
  peakEndMs: number;
  endMs: number;
  /**
   * How far it went. Degrees for a plié (knee bend), tendu and battement (the leg's
   * angle). For a retiré the height of the foot, and for a relevé the rise of the
   * heels, as a share of the lower leg.
   */
  height: number;
  /**
   * How much more the knees bent at the peak than when the dancer stands, in degrees.
   * Null where a bent knee is the movement itself, or was not measured.
   */
  workingBend: number | null;
  supportingBend: number | null;
}

interface LegAt {
  bend: number;
  /** Between straight down and the line from hip to ankle, in degrees. */
  lift: number;
  /** Height in the picture. Smaller is higher. */
  hip: number;
  ankle: { x: number; y: number };
  toe: { x: number; y: number } | null;
}
type Pair = Record<"left" | "right", LegAt>;

const TOES = { left: 31, right: 32 };

/** Both legs in pixels, or null: one leg alone cannot tell these movements apart. */
function measureLegs(frame: PoseFrame, poses: Poses): Pair | null {
  const legs = (["left", "right"] as const).map((side): LegAt | null => {
    const ids = side === "left" ? LEFT : RIGHT;
    const leg = measureLeg(frame, ids, poses);
    const [hip, ankle, toe] = [ids[0], ids[2], TOES[side]].map((id) => frame.landmarks?.[id]);
    if (!leg || !hip || !ankle) return null;
    const pixels = (mark: { x: number; y: number }) => ({ x: mark.x * poses.width, y: mark.y * poses.height });
    const [from, to] = [pixels(hip), pixels(ankle)];
    return {
      bend: leg.bend,
      lift: (Math.atan2(Math.abs(to.x - from.x), to.y - from.y) * 180) / Math.PI,
      hip: from.y,
      ankle: to,
      toe: isClear(toe) ? pixels(toe) : null,
    };
  });
  const [left, right] = legs;
  return left && right ? { left, right } : null;
}

/** What stays the same during a recording. */
interface Body {
  /** Length of a lower leg in pixels. */
  shin: number;
  /** How bent each knee looks when the dancer stands. */
  standing: Record<"left" | "right", number>;
}

const share = (values: number[], part: number) =>
  [...values].sort((a, b) => a - b)[Math.floor(values.length * part)] ?? NaN;

function describeBody(poses: Poses, pairs: Pair[]): Body {
  const shins = poses.frames.flatMap(({ landmarks }) =>
    [LEFT, RIGHT].flatMap(([, kneeId, ankleId]) => {
      const [knee, ankle] = [landmarks?.[kneeId], landmarks?.[ankleId]];
      return isClear(knee) && isClear(ankle)
        ? [Math.hypot((ankle.x - knee.x) * poses.width, (ankle.y - knee.y) * poses.height)]
        : [];
    }),
  );
  const standing = (side: "left" | "right") => share(pairs.map((pair) => pair[side].bend), 0.1);
  // Pointing towards the camera makes a leg look shorter, never longer.
  return { shin: share(shins, 0.8), standing: { left: standing("left"), right: standing("right") } };
}

/** The slow start and end of a movement are not measured, so the shortest times are short. */
const COMMON = { maxGapMs: MAX_GAP_MS, smoothingMs: 100, restMs: 150 };

interface Definition {
  movement: Exclude<Movement, "plie">;
  settings: CycleSettings;
  /** Above this, the lowest position seen is not a resting position. */
  maxRest: number;
  value: (working: LegAt, supporting: LegAt, body: Body) => number | null;
  /** What tells it apart from other movements with the same value. */
  accept: (cycle: Cycle<Moment>, rest: number, body: Body) => boolean;
}
interface Moment {
  working: LegAt;
  supporting: LegAt;
}

const atPeak = (cycle: Cycle<Moment>, of: (moment: Moment) => number) =>
  median(cycle.peak.map(({ at }) => of(at)));

/** If both legs lean the same way, the body moved and no leg was lifted. */
function onlyOneLifts(cycle: Cycle<Moment>, rest: number) {
  const before = cycle.all[0].at.supporting.lift;
  return Math.abs(atPeak(cycle, (m) => m.supporting.lift) - before) <= (cycle.highest - rest) / 2;
}

/** From here a lifted leg is called a grand battement, and below it a tendu. */
export const HIGH_LIFT = 45;
/** More bend than this on the way is another movement, such as a développé. */
const MAX_LIFTED_BEND = 60;

const straightEnough = (cycle: Cycle<Moment>) =>
  cycle.all.every(({ at }) => at.working.bend <= MAX_LIFTED_BEND);

const LIFT: CycleSettings = {
  ...COMMON,
  leave: 8,
  back: 5,
  minHeight: 12,
  minDurationMs: 400,
  peakBand: 5,
  maxReversal: 10,
};

const DEFINITIONS: Definition[] = [
  {
    movement: "releve",
    settings: { ...COMMON, leave: 0.07, back: 0.045, minHeight: 0.1, minDurationMs: 350, peakBand: 0.04, maxReversal: 0.1 },
    maxRest: Infinity, // depends on the foot and the camera
    value: ({ ankle: a, toe: s }, { ankle: b, toe: t }, { shin }) =>
      s && t ? (s.y - a.y + t.y - b.y) / 2 / shin : null,
    accept: (cycle, _, { shin }) => {
      const before = cycle.all[0].at;
      // The body goes up. In a deep plié the heels rise too, but the body goes down.
      if (atPeak(cycle, (m) => m.working.hip) >= before.working.hip) return false;
      // The toes of both feet stay on the floor. In a jump, or on one foot, they leave it.
      return (["working", "supporting"] as const).every((leg) => {
        const toes = cycle.all.map(({ at }) => at[leg].toe?.y ?? NaN);
        return (toes[0] ?? NaN) - Math.min(...toes) <= 0.2 * shin;
      });
    },
  },
  {
    movement: "tendu",
    settings: LIFT,
    maxRest: 25,
    value: ({ lift }) => lift,
    accept: (cycle, rest) =>
      cycle.highest < HIGH_LIFT && straightEnough(cycle) && onlyOneLifts(cycle, rest),
  },
  {
    movement: "battement",
    settings: { ...LIFT, maxReversal: 15 },
    maxRest: 25,
    value: ({ lift }) => lift,
    accept: (cycle, rest) =>
      cycle.highest >= HIGH_LIFT && straightEnough(cycle) && onlyOneLifts(cycle, rest),
  },
  {
    movement: "retire",
    settings: { ...COMMON, leave: 0.15, back: 0.08, minHeight: 0.4, minDurationMs: 400, peakBand: 0.08, maxReversal: 0.2 },
    maxRest: 0.3,
    value: ({ ankle: a }, { ankle: b }, { shin }) => (b.y - a.y) / shin,
    accept: (cycle, _, { shin, standing }) =>
      atPeak(cycle, (m) => m.working.bend) >= 45 &&
      atPeak(cycle, (m) => m.supporting.bend) - Math.max(standing.left, standing.right) <= 45 &&
      // The foot is by the other leg. Further away it is an attitude or a développé.
      atPeak(cycle, (m) => Math.abs(m.working.ankle.x - m.supporting.ankle.x)) <= 0.8 * shin,
  },
];

const SIDES = ["left", "right"] as const;

/** Sharing more than this of the shorter one means they cannot both be right. */
const MAX_SHARED = 0.25;
const sharedPart = (a: Rep, b: Rep) =>
  Math.max(0, Math.min(a.endMs, b.endMs) - Math.max(a.startMs, b.startMs)) /
  Math.min(a.endMs - a.startMs, b.endMs - b.startMs);

/** Pliés in the shape that all movements share. */
export const plieReps = ({ repetitions }: PlieAnalysis): Rep[] =>
  repetitions.map((plie) => ({
    movement: "plie",
    side: "both",
    startMs: plie.startMs,
    peakStartMs: plie.bottomStartMs,
    peakEndMs: plie.bottomEndMs,
    endMs: plie.endMs,
    height: plie.maxBendDeg,
    workingBend: null,
    supportingBend: null,
  }));

/** Every movement that was found, in order. The same moment can match more than one. */
export function findMovements(poses: Poses, wanted: readonly Movement[] = MOVEMENTS): Rep[] {
  const pairs: [number, Pair][] = poses.frames.flatMap((frame): [number, Pair][] => {
    const pair = measureLegs(frame, poses);
    return pair ? [[frame.timestampMs, pair]] : [];
  });
  const body = describeBody(poses, pairs.map(([, pair]) => pair));
  const found: Rep[] = [];
  if (wanted.includes("plie")) found.push(...plieReps(analysePlie(poses)));
  if (!(body.shin > 0)) return found;
  for (const definition of DEFINITIONS) {
    if (!wanted.includes(definition.movement)) continue;
    // A relevé uses both feet at once, so one pass is enough.
    for (const side of definition.movement === "releve" ? (["left"] as const) : SIDES) {
      found.push(...findOne(definition, side, pairs, body));
    }
  }
  // Bent knees in a relevé look like a plié, but in a plié the body does not go up.
  const releves = found.filter((rep) => rep.movement === "releve");
  return found
    .filter((rep) => rep.movement !== "plie" || releves.every((r) => sharedPart(r, rep) <= MAX_SHARED))
    .sort((a, b) => a.startMs - b.startMs);
}

function findOne(
  { movement, settings, maxRest, value, accept }: Definition,
  side: "left" | "right",
  pairs: [number, Pair][],
  body: Body,
): Rep[] {
  const other = side === "left" ? "right" : "left";
  const samples = pairs.flatMap(([ms, pair]): Sample<Moment>[] => {
    const at = { working: pair[side], supporting: pair[other] };
    const height = value(at.working, at.supporting, body);
    return height === null ? [] : [{ ms, value: height, at }];
  });
  if (!samples.length) return [];
  const { pieces, rest } = prepare(samples as Samples<Moment>, settings);
  if (rest === null || rest > maxRest) return [];

  const found: Rep[] = [];
  for (const piece of pieces) {
    walk(piece, rest, settings, (cycle) => {
      if (!accept(cycle, rest, body)) return;
      const working = atPeak(cycle, (m) => m.working.bend) - body.standing[side];
      const supporting = atPeak(cycle, (m) => m.supporting.bend) - body.standing[other];
      const both = movement === "releve";
      found.push({
        movement,
        side: both ? "both" : side,
        startMs: cycle.all[0].ms,
        peakStartMs: cycle.peak[0].ms,
        peakEndMs: last(cycle.peak).ms,
        endMs: last(cycle.all).ms,
        // A tendu starts next to the other foot, where the leg is not quite vertical.
        height: movement === "retire" ? cycle.highest : cycle.highest - rest,
        workingBend: both || movement === "retire" ? null : Math.max(0, working),
        supportingBend: Math.max(0, both ? Math.max(working, supporting) : supporting),
      });
    });
  }
  return found;
}

/** A shorter time without a clear view cannot hide a movement. */
export const MIN_PART_MS = PLIE.minDurationMs;

/** The share of the video in which both legs were clear enough to measure. */
export const bothLegs = (poses: Poses) =>
  poses.frames.length
    ? poses.frames.filter((frame) => measureLegs(frame, poses)).length / poses.frames.length
    : 0;

export interface Part {
  /**
   * `movement`: matched one definition. `unclear`: the legs moved, but matched none or
   * more than one. `unseen`: the legs could not be followed.
   */
  kind: "movement" | "unclear" | "unseen";
  startMs: number;
  endMs: number;
  /** Everything that matched. Empty when nothing did. */
  reps: Rep[];
}

/** Movements this close together are shown as one part. */
const SAME_PART_MS = 1500;

/** Divides a whole video into parts. Standing still is left out. */
export function divideVideo(poses: Poses): Part[] {
  const reps = findMovements(poses);
  const parts: Part[] = [];
  for (const rep of reps) {
    const before = parts.at(-1);
    const shared = Math.max(
      0,
      ...(before?.reps ?? []).map(
        (r) => sharedPart(r, rep),
      ),
    );
    if (before && shared > MAX_SHARED) {
      // Only the movements that clash become unclear, not the clear ones before them.
      const clear = before.kind === "movement" ? before.reps.filter((r) => r.endMs <= rep.startMs) : [];
      if (clear.length) {
        const clashing = before.reps.filter((r) => !clear.includes(r));
        parts[parts.length - 1] = partOf("movement", clear);
        parts.push(partOf("unclear", [...clashing, rep]));
      } else {
        parts[parts.length - 1] = partOf("unclear", [...before.reps, rep]);
      }
    } else if (
      before?.kind === "movement" &&
      before.reps[0]?.movement === rep.movement &&
      rep.startMs - before.endMs <= SAME_PART_MS
    ) {
      parts[parts.length - 1] = partOf("movement", [...before.reps, rep]);
    } else {
      parts.push(partOf("movement", [rep]));
    }
  }
  for (const kind of ["unseen", "unclear"] as const) {
    const ranges = kind === "unseen" ? unseen(poses) : moving(poses);
    for (const [startMs, endMs] of subtract(ranges, reps)) {
      if (endMs - startMs >= MIN_PART_MS) parts.push({ kind, startMs, endMs, reps: [] });
    }
  }
  return parts.sort((a, b) => a.startMs - b.startMs);
}

function partOf(kind: Part["kind"], reps: Rep[]): Part {
  return {
    kind,
    startMs: Math.min(...reps.map((r) => r.startMs)),
    endMs: Math.max(...reps.map((r) => r.endMs)),
    reps,
  };
}

/** The largest knee bend and leg angle in a part, in degrees. */
export function largest(poses: Poses, { startMs, endMs }: Part): { bend: number; lift: number } {
  const legs = poses.frames
    .filter(({ timestampMs }) => timestampMs >= startMs && timestampMs <= endMs)
    .flatMap((frame) => Object.values(measureLegs(frame, poses) ?? {}) as LegAt[]);
  return {
    bend: Math.max(0, ...legs.map((leg) => leg.bend)),
    lift: Math.max(0, ...legs.map((leg) => leg.lift)),
  };
}

type Range = [number, number];

function unseen(poses: Poses): Range[] {
  const start = poses.frames[0]?.timestampMs ?? 0;
  const end = poses.frames.at(-1)?.timestampMs ?? 0;
  const seen = poses.frames.filter((frame) => measureLegs(frame, poses)).map((f) => f.timestampMs);
  const edges = [start, ...seen, end];
  return edges.slice(1).map((ms, i): Range => [edges[i] ?? ms, ms]).filter(([a, b]) => b - a > MAX_GAP_MS);
}

/** Times in which a knee or ankle travelled clearly further than the noise. */
function moving(poses: Poses): Range[] {
  const pairs = poses.frames.flatMap((frame): [number, Pair][] => {
    const pair = measureLegs(frame, poses);
    return pair ? [[frame.timestampMs, pair]] : [];
  });
  const { shin } = describeBody(poses, pairs.map(([, pair]) => pair));
  const ranges: Range[] = [];
  for (const [i, [ms, now]] of pairs.entries()) {
    const earlier = pairs.slice(0, i).findLast(([at]) => ms - at >= 200);
    if (!earlier || ms - earlier[0] > 2 * MAX_GAP_MS) continue;
    const [from, before] = earlier;
    const travelled = Math.max(
      ...SIDES.map((side) =>
        Math.max(
          Math.hypot(now[side].ankle.x - before[side].ankle.x, now[side].ankle.y - before[side].ankle.y) / shin,
          Math.abs(now[side].bend - before[side].bend) / 60,
        ),
      ),
    );
    if (travelled < 0.15) continue;
    const open = ranges.at(-1);
    if (open && from <= open[1] + 300) open[1] = ms;
    else ranges.push([from, ms]);
  }
  return ranges;
}

/** A movement starts and ends slowly, just outside the times that are measured for it. */
const EDGE_MS = 400;

/** What is left of the ranges outside the movements that were found. */
function subtract(ranges: Range[], reps: Rep[]): Range[] {
  let left = ranges;
  for (const rep of reps) {
    const [startMs, endMs] = [rep.startMs - EDGE_MS, rep.endMs + EDGE_MS];
    left = left.flatMap(([a, b]): Range[] =>
      endMs <= a || startMs >= b
        ? [[a, b]]
        : [[a, startMs] as Range, [endMs, b] as Range].filter(([from, to]) => to > from),
    );
  }
  return left;
}
