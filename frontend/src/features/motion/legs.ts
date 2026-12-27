/** Measures both legs in every frame, and what stays the same during a recording. */
import { LEFT, measureLeg, RIGHT } from "./plie";
import { isClear, type PoseFrame, type Poses } from "./poses";

export interface LegAt {
  bend: number;
  /** Between straight down and the line from hip to ankle in the flat picture, in degrees. */
  lift: number;
  /** How far the ankle is below the hip in pixels. */
  drop: number;
  /** Height in the picture. Smaller is higher. */
  hip: number;
  ankle: { x: number; y: number };
  toe: { x: number; y: number } | null;
}
export type Pair = Record<"left" | "right", LegAt>;

const TOES = { left: 31, right: 32 };

/** Both legs in pixels, or null: one leg alone cannot tell these movements apart. */
export function measureLegs(frame: PoseFrame, poses: Poses): Pair | null {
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
      drop: to.y - from.y,
      hip: from.y,
      ankle: to,
      toe: isClear(toe) ? pixels(toe) : null,
    };
  });
  const [left, right] = legs;
  return left && right ? { left, right } : null;
}

/** What stays the same during a recording. */
export interface Body {
  /** Length of a lower leg in pixels. */
  shin: number;
  /** Length of a whole leg in pixels. */
  leg: number;
  /** How bent each knee looks when the dancer stands. */
  standing: Record<"left" | "right", number>;
}

const share = (values: number[], part: number) =>
  [...values].sort((a, b) => a - b)[Math.floor(values.length * part)] ?? NaN;

export function describeBody(poses: Poses, pairs: Pair[]): Body {
  const lengths = (part: 0 | 1) =>
    poses.frames.flatMap(({ landmarks }) =>
      [LEFT, RIGHT].flatMap((ids) => {
        const [from, to] = [landmarks?.[ids[part]], landmarks?.[ids[part + 1] ?? -1]];
        return isClear(from) && isClear(to)
          ? [Math.hypot((to.x - from.x) * poses.width, (to.y - from.y) * poses.height)]
          : [];
      }),
    );
  const standing = (side: "left" | "right") => share(pairs.map((pair) => pair[side].bend), 0.1);
  // Pointing towards the camera makes a leg look shorter, never longer.
  const shin = share(lengths(1), 0.8);
  return {
    shin,
    leg: share(lengths(0), 0.8) + shin,
    standing: { left: standing("left"), right: standing("right") },
  };
}

/** The share of the video in which both legs were clear enough to measure. */
export const bothLegs = (poses: Poses) =>
  poses.frames.length
    ? poses.frames.filter((frame) => measureLegs(frame, poses)).length / poses.frames.length
    : 0;

/** Both legs in each frame that shows them, with its time in milliseconds. */
export const legsOverTime = (poses: Poses) =>
  poses.frames.flatMap((frame): [number, Pair][] => {
    const pair = measureLegs(frame, poses);
    return pair ? [[frame.timestampMs, pair]] : [];
  });
