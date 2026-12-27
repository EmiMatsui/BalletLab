/** A calculated stick figure for tests. It can do things that must not be recognized. */
import type { Landmark, Poses } from "./poses";

export interface Shape {
  /** Angle of each thigh from vertical, outwards, in degrees. */
  thigh?: [number, number];
  /** How far each knee bends the lower leg back inwards. */
  knee?: [number, number];
  /** Rise of each ankle above the toes, as a share of the lower leg. */
  rise?: [number, number];
  /** How far the whole body is off the floor, as a share of the lower leg. */
  air?: number;
  /** How far the body moved sideways, as a share of the lower leg. */
  move?: number;
}
const SHIN = 100;
const [WIDTH, HEIGHT] = [1000, 1000];
const REST = 0.28; // an ankle is always a little higher than the toes

/** Both knees bend outwards, with the feet staying where they are. */
export const plie = (bend: number): Shape => ({ thigh: [bend / 2, bend / 2], knee: [bend, bend] });
/** The left leg goes sideways. */
export const lift = (angle: number, bend = 0, supporting = 0): Shape => ({
  thigh: [angle + bend / 2, supporting / 2],
  knee: [bend, supporting],
});
/** The left foot slides up along the other leg. */
export const retire = (bend: number): Shape => ({ thigh: [bend / 2, 0], knee: [bend, 0] });
export const releve = (rise: number, bend = 0): Shape => ({ ...plie(bend), rise: [rise, rise] });

function draw({ thigh = [0, 0], knee = [0, 0], rise = [0, 0], air = 0, move = 0 }: Shape): Landmark[] {
  const marks: Landmark[] = [];
  const turn = (degrees: number) => (degrees * Math.PI) / 180;
  const legs = [0, 1].map((i) => {
    const [a, b] = [turn(thigh[i] ?? 0), turn((thigh[i] ?? 0) - (knee[i] ?? 0))];
    return { a, b, length: SHIN * (Math.cos(a) + Math.cos(b) + (rise[i] ?? 0)) };
  });
  // The longer leg stands on the floor.
  const hips = 800 - Math.max(...legs.map((leg) => leg.length)) - air * SHIN;
  legs.forEach(({ a, b }, i) => {
    const out = i === 0 ? 1 : -1; // the left leg is on the right of the picture
    const x = 500 + move * SHIN + out * 20;
    const set = (id: number, px: number, py: number) => {
      marks[id + i] = { x: px / WIDTH, y: py / HEIGHT, visibility: 0.9 };
    };
    const [kneeX, kneeY] = [x + out * SHIN * Math.sin(a), hips + SHIN * Math.cos(a)];
    const [ankleX, ankleY] = [kneeX + out * SHIN * Math.sin(b), kneeY + SHIN * Math.cos(b)];
    set(23, x, hips);
    set(25, kneeX, kneeY);
    set(27, ankleX, ankleY);
    set(31, ankleX + out * 30, ankleY + SHIN * (REST + (rise[i] ?? 0)));
  });
  return marks;
}

/** Swaps the legs, so that the right one does it. */
export const mirrored = (shape: Shape): Shape => ({
  ...shape,
  ...(shape.thigh && { thigh: [shape.thigh[1], shape.thigh[0]] }),
  ...(shape.knee && { knee: [shape.knee[1], shape.knee[0]] }),
  ...(shape.rise && { rise: [shape.rise[1], shape.rise[0]] }),
});

function between(from: Shape, to: Shape, share: number): Shape {
  const mix = (a = 0, b = 0) => a + (b - a) * share;
  const both = (key: "thigh" | "knee" | "rise"): [number, number] => [
    mix(from[key]?.[0], to[key]?.[0]),
    mix(from[key]?.[1], to[key]?.[1]),
  ];
  return {
    thigh: both("thigh"),
    knee: both("knee"),
    rise: both("rise"),
    air: mix(from.air, to.air),
    move: mix(from.move, to.move),
  };
}

/**
 * Moves smoothly through [milliseconds, shape] pairs. The figure stands at first, and
 * wherever the shape is empty. `standing` is how that looks.
 */
export function film(steps: [number, Shape][], standing: Shape = {}): Poses {
  const everyMs = 66;
  const frames: Poses["frames"] = [];
  let [from, begin, ms]: [Shape, number, number] = [standing, 0, 0];
  for (const [length, shape] of [[500, {}], ...steps, [500, {}]] as [number, Shape][]) {
    const to = Object.keys(shape).length ? shape : standing;
    for (; ms < begin + length; ms += everyMs) {
      const share = (1 - Math.cos((Math.PI * (ms - begin)) / length)) / 2;
      frames.push({ timestampMs: ms, landmarks: draw(between(from, to, share)) });
    }
    begin += length;
    from = to;
  }
  return { width: WIDTH, height: HEIGHT, frames };
}

/** There and back, with a short rest after each. */
export const repeat = (shapes: Shape[], ms = 1500): [number, Shape][] =>
  shapes.flatMap((shape): [number, Shape][] => [[ms / 2, shape], [ms / 2, {}], [300, {}]]);
