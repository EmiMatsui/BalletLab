/**
 * The movements this app can find in body positions, as settings for one shared
 * calculation (cycles.ts). Plié keeps its own file, because the server has a copy.
 *
 * None of the numbers describes good technique. They only tell movements apart, are
 * experimental, and have been tried on drawings, not on real dancers.
 */
import { type Cycle, type CycleSettings, last, median, prepare, type Sample, type Samples, walk } from "./cycles";
import { type Body, describeBody, type LegAt, legsOverTime, type Pair } from "./legs";
import { analysePlie, type PlieAnalysis } from "./plie";
import { MAX_GAP_MS, type Poses } from "./poses";

export const MOVEMENTS = ["plie", "releve", "tendu", "retire", "battement"] as const;
export type Movement = (typeof MOVEMENTS)[number];
/** Which leg moved. `both` for a plié or a relevé. */
export type Side = "both" | "left" | "right";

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

/** Of its length, how much of a leg must show. Below this it points too much at the camera. */
const MIN_SHOWN = 0.6;
/** A leg that shows at least this much is measured in the flat picture, which is steadier. */
const FULLY_SHOWN = 0.9;

/**
 * How far a straight leg is lifted at the peak, in degrees, or null if that cannot be seen.
 * A leg that points towards the camera looks short, and its angle in the picture too small.
 * How far the ankle is below the hip does not depend on where the camera stands, so with
 * the leg's length it gives the real angle. This needs a level camera.
 */
function liftAtPeak(cycle: Cycle<Moment>, { leg }: Body): number | null {
  const shown = atPeak(cycle, ({ working: { drop, lift } }) => drop / Math.cos((lift * Math.PI) / 180) / leg);
  if (shown < MIN_SHOWN) return null;
  if (shown >= FULLY_SHOWN) return cycle.highest;
  const drop = atPeak(cycle, (m) => m.working.drop) / leg;
  return Math.max(cycle.highest, (Math.acos(Math.max(-1, Math.min(1, drop))) * 180) / Math.PI);
}

/** If both legs lean the same way, the body moved and no leg was lifted. */
function onlyOneLifts(cycle: Cycle<Moment>, rest: number) {
  const before = cycle.all[0].at.supporting.lift;
  return Math.abs(atPeak(cycle, (m) => m.supporting.lift) - before) <= (cycle.highest - rest) / 2;
}

/** From here a lifted leg is called a grand battement, and below it a tendu. */
export const HIGH_LIFT = 45;
/** More bend than this on the way is another movement, such as a développé. */
const MAX_LIFTED_BEND = 60;

const isLift = (cycle: Cycle<Moment>, rest: number) =>
  cycle.all.every(({ at }) => at.working.bend <= MAX_LIFTED_BEND) && onlyOneLifts(cycle, rest);

/** With the foot by the other knee the ankle is one lower leg up. Much higher is another movement. */
const MAX_RETIRE = 1.3;

/** Less than this is how much a hip seems to move when nothing but a leg does. */
const MIN_HIP_RISE = 0.05;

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
      if (before.working.hip - atPeak(cycle, (m) => m.working.hip) < MIN_HIP_RISE * shin) return false;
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
    accept: (cycle, rest, body) => (liftAtPeak(cycle, body) ?? Infinity) < HIGH_LIFT && isLift(cycle, rest),
  },
  {
    movement: "battement",
    settings: { ...LIFT, maxReversal: 15 },
    maxRest: 25,
    value: ({ lift }) => lift,
    accept: (cycle, rest, body) => (liftAtPeak(cycle, body) ?? 0) >= HIGH_LIFT && isLift(cycle, rest),
  },
  {
    movement: "retire",
    settings: { ...COMMON, leave: 0.15, back: 0.08, minHeight: 0.4, minDurationMs: 400, peakBand: 0.08, maxReversal: 0.2 },
    maxRest: 0.3,
    value: ({ ankle: a }, { ankle: b }, { shin }) => (b.y - a.y) / shin,
    accept: (cycle, _, { shin, standing }) =>
      atPeak(cycle, (m) => m.working.bend) >= 45 &&
      cycle.highest <= MAX_RETIRE &&
      atPeak(cycle, (m) => m.supporting.bend) - Math.max(standing.left, standing.right) <= 45 &&
      // The foot is by the other leg. Further away it is an attitude or a développé.
      atPeak(cycle, (m) => Math.abs(m.working.ankle.x - m.supporting.ankle.x)) <= 0.8 * shin,
  },
];

export const SIDES = ["left", "right"] as const;

/** Sharing more than this of the shorter one means they cannot both be right. */
export const MAX_SHARED = 0.25;
export const sharedPart = (a: Rep, b: Rep) =>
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
  const pairs = legsOverTime(poses);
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
        height:
          movement === "retire"
            ? cycle.highest
            : ((movement === "releve" ? null : liftAtPeak(cycle, body)) ?? cycle.highest) - rest,
        workingBend: both || movement === "retire" ? null : Math.max(0, working),
        supportingBend: Math.max(0, both ? Math.max(working, supporting) : supporting),
      });
    });
  }
  return found;
}
