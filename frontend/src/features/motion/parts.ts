/** Divides a whole video into parts: movements, unclear times and times without a view. */
import { describeBody, type LegAt, legsOverTime, measureLegs } from "./legs";
import { findMovements, MAX_SHARED, type Rep, sharedPart, SIDES } from "./movements";
import { SETTINGS as PLIE } from "./plie";
import { MAX_GAP_MS, type Poses } from "./poses";

/** A shorter time without a clear view cannot hide a movement. */
export const MIN_PART_MS = PLIE.minDurationMs;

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
  const pairs = legsOverTime(poses);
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
