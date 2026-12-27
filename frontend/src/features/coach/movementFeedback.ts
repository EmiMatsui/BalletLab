/**
 * What to say about repetitions of one movement. Like feedback.ts, which does this for
 * pliés: only differences between the dancer's own repetitions, and knees that bent
 * more than when the same dancer stands. Never a comparison with an ideal.
 */
import { median } from "../motion/cycles";
import type { Movement, Rep, Side } from "../motion/movements";
import { roundDegrees } from "../motion/plie";
import { observe, type Plie } from "./feedback";

export interface MovementWords {
  /** For headings and counting. */
  name: string;
  many: string;
  /** The heading of the column with the height. */
  height: string;
  /** Where to put the camera, and what it cannot tell. */
  filming: string;
}

export const WORDS: Record<Movement, MovementWords> = {
  plie: {
    name: "plié",
    many: "pliés",
    height: "Knee bend",
    filming: "Film from the front with your knees opening sideways, or from the side.",
  },
  releve: {
    name: "relevé",
    many: "relevés",
    height: "Rise, compared with your highest",
    filming:
      "Film from the front or the side, with both feet clearly in the picture. Rise on both feet, and stand flat in between.",
  },
  tendu: {
    name: "tendu",
    many: "tendus",
    height: "Leg angle",
    filming:
      "Film from the front for tendus to the side, and from the side for front and back. A leg that points at the camera cannot be measured. A low dégagé is counted as a tendu too.",
  },
  retire: {
    name: "retiré",
    many: "retirés",
    height: "Foot height, in lower legs",
    filming: "Film from the front. Stand on both feet in between.",
  },
  battement: {
    name: "grand battement",
    many: "grands battements",
    height: "Leg angle",
    filming:
      "Film from the front for battements to the side, and from the side for front and back. Leave room for the leg in the picture. Any straight leg lifted 45° or more is counted.",
  },
};

export type Finding = "keep_height" | "same_height" | "tempo" | "way_back" | "sides" | "working_knee" | "supporting_knee";

/** One thing that was measured. The text is made only from these numbers. */
export interface Note {
  finding: Finding;
  kind: "steady" | "focus";
  side: Side;
  severity: number;
  /** The measured difference, rounded as in the text. */
  amount: number;
  unit: "degrees" | "percent";
  /** How many repetitions it is about. */
  count: number;
  text: string;
  /** Something to try. Only for a focus. */
  suggestion: string;
  /** Where to look, in milliseconds. */
  examples: number[];
}

/** With fewer, one odd repetition would decide everything. */
export const MIN_REPS = 3;

/** For noticing a difference. Experimental, and not a standard of technique. */
export const RULES = {
  version: "1",
  height: {
    releve: { steady: 0.12, mention: 0.3, severe: 0.8 }, // share of the usual rise
    tendu: { steady: 4, mention: 8, severe: 20 }, // degrees
    retire: { steady: 0.08, mention: 0.2, severe: 0.6 }, // share of the lower leg
    battement: { steady: 7, mention: 15, severe: 40 }, // degrees
  },
  tempo: { steady: 0.15, mention: 0.35, severe: 1 }, // share of the usual length
  knee: { steady: 7, mention: 15, severe: 40 }, // degrees more than standing
} as const;

const to5 = (value: number) => Math.round(value / 5) * 5;
const range = (values: number[]) => Math.max(...values) - Math.min(...values);
const inDegrees = (movement: Movement) => ["plie", "tendu", "battement"].includes(movement);

/** How far one repetition went, for the table. */
export function describeHeight({ movement, height }: Rep, all: Rep[]): string {
  if (inDegrees(movement)) return roundDegrees(height);
  // The rise depends on the shoe, the foot and the camera, so only the comparison is shown.
  if (movement === "releve") {
    return `${to5((height / Math.max(...all.map((r) => r.height))) * 100)}%`;
  }
  return `${to5(height * 100)}%`;
}

/** Everything worth saying about repetitions of one movement, in no particular order. */
export function noteMovement(reps: Rep[]): Note[] {
  const [first] = reps;
  if (!first) return [];
  if (first.movement === "plie") return notePlies(reps);
  const notes = (["both", "left", "right"] as const).flatMap((side) => {
    const own = reps.filter((rep) => rep.side === side);
    return own.length >= MIN_REPS ? noteEvenness(own) : [];
  });
  return keepStrongest([...notes, ...noteSides(reps), ...noteKnees(reps)]);
}

const leg = (side: Side) => (side === "both" ? "" : `On your ${side} leg, `);
const start = (sentence: string) => sentence.charAt(0).toUpperCase() + sentence.slice(1);

/** A repetition list is in order, and all from the same leg. */
function noteEvenness(reps: Rep[]): Note[] {
  const [first] = reps;
  if (!first || first.movement === "plie") return [];
  const { movement, side } = first;
  const { many, name } = WORDS[movement];
  const rules = RULES.height[movement];
  const usual = median(reps.map((r) => r.height));
  // A relevé is compared with the dancer's usual one, the others directly.
  const heights = reps.map((r) => (movement === "releve" ? r.height / usual : r.height));
  const degrees = inDegrees(movement);
  const amount = (value: number) => to5(degrees ? value : value * 100);
  const words = (value: number) =>
    degrees
      ? `about ${amount(value)}°`
      : `about ${amount(value)}% of ${movement === "releve" ? "your usual rise" : "your lower leg"}`;
  const third = Math.floor(reps.length / 3);
  const lost = median(heights.slice(0, third)) - median(heights.slice(-third));
  const common = { side, unit: degrees ? "degrees" : "percent", count: reps.length } as const;
  const starts = (values: number[]) =>
    [Math.max(...values), Math.min(...values)].map((v) => reps[values.indexOf(v)]?.startMs ?? 0);
  const notes: Note[] = [];
  if (lost >= rules.mention) {
    notes.push({
      ...common,
      finding: "keep_height",
      kind: "focus",
      severity: severity(lost, rules),
      amount: amount(lost),
      text: start(`${leg(side)}your last ${many} were ${words(lost)} lower than your first.`),
      suggestion: `Do fewer ${many}, and stop while the last still feels like the first. Then add one at a time.`,
      examples: [first.startMs, reps.at(-1)?.startMs ?? 0],
    });
  } else {
    const spread = range(heights);
    if (spread >= rules.mention) {
      notes.push({
        ...common,
        finding: "same_height",
        kind: "focus",
        severity: severity(spread, rules),
        amount: amount(spread),
        text: start(`${leg(side)}your highest ${name} was ${words(spread)} higher than your lowest.`),
        suggestion: `Choose a height you can repeat comfortably, and aim for it in every ${name}.`,
        examples: starts(heights),
      });
    } else if (spread <= rules.steady) {
      notes.push({
        ...common,
        finding: "same_height",
        kind: "steady",
        severity: 0,
        amount: amount(spread),
        text: start(`${leg(side)}all ${reps.length} ${many} reached about the same height.`),
        suggestion: "",
        examples: starts(heights),
      });
    }
  }
  const times = reps.map((r) => r.endMs - r.startMs);
  const uneven = range(times) / median(times);
  const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
  const tempo = { ...common, finding: "tempo", unit: "percent", amount: to5(uneven * 100), examples: starts(times) } as const;
  if (uneven >= RULES.tempo.mention) {
    notes.push({
      ...tempo,
      kind: "focus",
      severity: severity(uneven, RULES.tempo),
      text: start(`${leg(side)}your slowest ${name} took ${seconds(Math.max(...times))} and your quickest ${seconds(Math.min(...times))}.`),
      suggestion: `Count aloud or use slow music, with the same number of counts for every ${name}.`,
    });
  } else if (uneven <= RULES.tempo.steady) {
    notes.push({
      ...tempo,
      kind: "steady",
      severity: 0,
      text: start(`${leg(side)}your tempo was steady, at about ${seconds(median(times))} each.`),
      suggestion: "",
    });
  }
  return notes;
}

function noteSides(reps: Rep[]): Note[] {
  const [first] = reps;
  if (!first || first.movement === "plie" || first.movement === "releve") return [];
  const { movement } = first;
  const of = (side: Side) => reps.filter((rep) => rep.side === side);
  const [left, right] = [of("left"), of("right")];
  if (Math.min(left.length, right.length) < MIN_REPS) return [];
  const [a, b] = [left, right].map((own) => median(own.map((r) => r.height))) as [number, number];
  const difference = Math.abs(a - b);
  const rules = RULES.height[movement];
  if (difference < rules.mention) return [];
  const higher = a > b ? left : right;
  const amount = to5(inDegrees(movement) ? difference : difference * 100);
  const words = inDegrees(movement) ? `about ${amount}°` : `about ${amount}% of your lower leg`;
  return [
    {
      finding: "sides",
      kind: "focus",
      side: a > b ? "left" : "right",
      severity: severity(difference, rules),
      amount,
      unit: inDegrees(movement) ? "degrees" : "percent",
      count: reps.length,
      text: `Your ${a > b ? "left" : "right"} leg usually went ${words} higher than the other. The camera's position can also cause this.`,
      suggestion:
        "Film once more with the camera straight in front of you. If the difference stays, start with the lower side next time.",
      examples: [higher[0]?.startMs ?? 0, (higher === left ? right : left)[0]?.startMs ?? 0],
    },
  ];
}

const KNEES = {
  working_knee: { key: "workingBend", who: "the knee of your lifted leg" },
  supporting_knee: { key: "supportingBend", who: "your supporting knee" },
} as const;

/** A straight knee looks straight from every direction, so an apparent bend means something. */
function noteKnees(reps: Rep[]): Note[] {
  const [first] = reps;
  if (!first) return [];
  const { many, name } = WORDS[first.movement];
  return (["working_knee", "supporting_knee"] as const).flatMap((finding): Note[] => {
    const { key } = KNEES[finding];
    const who = first.movement === "releve" ? "your knees" : KNEES[finding].who;
    const measured = reps.filter((rep) => rep[key] !== null);
    const bend = (rep: Rep) => rep[key] ?? 0;
    const bent = measured.filter((rep) => bend(rep) >= RULES.knee.mention);
    const common = { finding, side: "both", unit: "degrees" } as const;
    // Once can be a mistake of the measurement.
    if (bent.length >= 2 && bent.length >= measured.length / 2) {
      const usual = median(bent.map(bend));
      const most = bent.reduce((a, b) => (bend(b) > bend(a) ? b : a));
      return [
        {
          ...common,
          kind: "focus",
          severity: severity(usual, RULES.knee),
          amount: to5(usual),
          count: bent.length,
          text: `In ${bent.length} of ${measured.length} ${many}, ${who} bent about ${to5(usual)}° more at the highest point than when you stand.`,
          suggestion: `If your exercise asks for ${first.movement === "releve" ? "straight knees" : "a straight knee"}, try a lower ${name} that keeps ${first.movement === "releve" ? "them" : "it"} as straight as when you stand.`,
          examples: [most.peakStartMs],
        },
      ];
    }
    if (measured.length >= MIN_REPS && measured.every((rep) => bend(rep) <= RULES.knee.steady)) {
      return [
        {
          ...common,
          kind: "steady",
          severity: 0,
          amount: 0,
          count: measured.length,
          text: `${start(who)} stayed about as straight as when you stand.`,
          suggestion: "",
          examples: [first.peakStartMs],
        },
      ];
    }
    return [];
  });
}

const PLIE_FINDINGS = { keep_depth: "keep_height", same_depth: "same_height", tempo: "tempo", way_up: "way_back" } as const;

/** The same rules as on the practice page, in the shape used here. */
function notePlies(reps: Rep[]): Note[] {
  const plies = reps.map(
    (rep): Plie => ({
      startMs: rep.startMs,
      bottomStartMs: rep.peakStartMs,
      bottomEndMs: rep.peakEndMs,
      endMs: rep.endMs,
      maxBendDeg: rep.height,
    }),
  );
  return observe(plies).map((o) => ({
    finding: PLIE_FINDINGS[o.focus],
    kind: o.kind,
    side: "both",
    severity: o.severity,
    amount: to5(o.focus === "tempo" ? o.value * 100 : o.focus === "way_up" ? (o.value - 1) * 100 : o.value),
    unit: o.focus === "tempo" || o.focus === "way_up" ? "percent" : "degrees",
    count: reps.length,
    text: o.text,
    suggestion: o.suggestion,
    examples: o.examples.map((n) => plies[n]?.startMs ?? 0),
  }));
}

function severity(value: number, { mention, severe }: { mention: number; severe: number }) {
  return Math.min(1, (value - mention) / (severe - mention));
}

/** The same thing on both legs is said once, for the leg where it is clearest. */
function keepStrongest(notes: Note[]): Note[] {
  return notes.filter((note) =>
    notes.every((other) => other === note || other.finding !== note.finding || beats(note, other, notes)),
  );
}

function beats(note: Note, other: Note, all: Note[]) {
  // One leg being steady is not worth saying when the other was not.
  if (note.kind !== other.kind) return note.kind === "focus";
  if (note.severity !== other.severity) return note.severity > other.severity;
  return note.kind === "steady" || all.indexOf(note) < all.indexOf(other);
}

/** The few things to show, the clearest first. */
export function pickNotes(notes: Note[]) {
  const ranked = [...notes].sort((a, b) => b.severity - a.severity);
  return {
    steady: ranked.filter((n) => n.kind === "steady").slice(0, 2),
    focuses: ranked.filter((n) => n.kind === "focus").slice(0, 2),
  };
}
