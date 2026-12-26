/**
 * Turns measured pliés into a few things to say about them.
 *
 * Pliés are compared only with the dancer's own others, never with an ideal.
 * Every sentence is made from a number in `Measures`, so it can be checked.
 */
import { type Repetition, roundDegrees } from "../pose/plie";

export type Plie = Omit<Repetition, "confidence">;
export type Focus = "keep_depth" | "same_depth" | "tempo" | "way_up";

/** With fewer, one odd plié would decide everything. */
export const MIN_PLIES = 3;

/**
 * How large a difference must be before it is mentioned, and when it counts as
 * severe. `steady` is small enough to praise. These are experimental settings
 * for noticing a difference. They are not standards of technique.
 */
export const RULES = {
  version: "1",
  keep_depth: { steady: 4, mention: 10, severe: 30 }, // degrees
  same_depth: { steady: 6, mention: 12, severe: 35 }, // degrees
  tempo: { steady: 0.15, mention: 0.35, severe: 1 }, // share of a usual plié
  way_up: { steady: 1.2, mention: 1.5, severe: 3 }, // times longer
} as const;

/** Experimental weights: how much each thing counts when choosing what to say first. */
export const WEIGHTS = { severity: 0.5, recurrence: 0.3, goal: 0.2 };

const FOCUSES: Focus[] = ["keep_depth", "same_depth", "tempo", "way_up"];

export interface Measures {
  count: number;
  depth: number;
  /** Deepest minus shallowest. */
  depthRange: number;
  /** How much shallower the last pliés were than the first. Negative means deeper. */
  depthLost: number;
  seconds: number;
  /** Longest minus shortest, as a share of the usual one. */
  tempoRange: number;
  downSeconds: number;
  upSeconds: number;
}

export interface Observation {
  focus: Focus;
  kind: "steady" | "focus";
  /** From 0, just worth mentioning, to 1. */
  severity: number;
  /** The measured difference, in the unit of its rule. */
  value: number;
  /** What was seen, with its numbers. */
  text: string;
  /** Something to try. Only for a focus. */
  suggestion: string;
  /** The pliés, counted from 0, where it shows best. */
  examples: number[];
}

const FOCUS_TEXT: Record<Focus, { title: string; goal: string; suggestion: string }> = {
  keep_depth: {
    title: "Keeping your depth to the end",
    goal: "Keep my depth until the last plié",
    suggestion:
      "Do fewer pliés, and stop while the last still feels like the first. Then add one at a time.",
  },
  same_depth: {
    title: "The same depth every time",
    goal: "Make every plié the same depth",
    suggestion: "Choose a depth you can repeat comfortably, and aim for it in every plié.",
  },
  tempo: {
    title: "A steady tempo",
    goal: "Keep a steady tempo",
    suggestion: "Count aloud or use slow music, with the same number of counts for every plié.",
  },
  way_up: {
    title: "Matching the way down and the way up",
    goal: "Take as long to come up as to go down smoothly",
    suggestion:
      "If your exercise asks for even counts, try the same number of counts down and up.",
  },
};
export const describeFocus = (focus: Focus) => FOCUS_TEXT[focus];
export const isFocus = (value: string | null): value is Focus =>
  FOCUSES.some((focus) => focus === value);

/** In this order, because "keep my depth" also contains "depth". */
const GOAL_WORDS: [Focus, RegExp][] = [
  ["keep_depth", /until the last|to the end|tired|stamina|endurance/i],
  ["same_depth", /depth|deep/i],
  ["tempo", /tempo|rhythm|timing|music|count|steady/i],
  ["way_up", /control|smooth|rush/i],
];

/** Which focus a goal is about, or null if it is about something that is not measured. */
export function focusOfGoal(goal: string | null | undefined): Focus | null {
  return GOAL_WORDS.find(([, words]) => words.test(goal ?? ""))?.[0] ?? null;
}

export function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const half = Math.floor(sorted.length / 2);
  const upper = sorted[half] ?? NaN;
  return sorted.length % 2 ? upper : ((sorted[half - 1] ?? NaN) + upper) / 2;
}

const range = (values: number[]) => Math.max(...values) - Math.min(...values);
const duration = (plie: Plie) => plie.endMs - plie.startMs;

/** Null when there are too few pliés to say anything. */
export function measure(plies: Plie[]): Measures | null {
  if (plies.length < MIN_PLIES) return null;
  const depths = plies.map((plie) => plie.maxBendDeg);
  const times = plies.map(duration);
  // A third at each end, so that one odd plié matters less in a long set.
  const third = Math.floor(plies.length / 3);
  const usual = median(times);
  return {
    count: plies.length,
    depth: median(depths),
    depthRange: range(depths),
    depthLost: median(depths.slice(0, third)) - median(depths.slice(-third)),
    seconds: usual / 1000,
    tempoRange: range(times) / usual,
    downSeconds: median(plies.map((p) => p.bottomStartMs - p.startMs)) / 1000,
    upSeconds: median(plies.map((p) => p.endMs - p.bottomEndMs)) / 1000,
  };
}

const deg = (value: number) => (value < 2.5 ? "less than 5°" : `about ${roundDegrees(value)}`);
const sec = (value: number) => `${value.toFixed(1)} s`;

/** Everything worth saying, in no particular order. */
export function observe(plies: Plie[]): Observation[] {
  const found = measure(plies);
  if (!found) return [];
  const depths = plies.map((plie) => plie.maxBendDeg);
  const times = plies.map(duration);
  const ends = (values: number[]) => [
    values.indexOf(Math.max(...values)),
    values.indexOf(Math.min(...values)),
  ];
  const slower = Math.max(found.downSeconds, found.upSeconds);
  const ratio = slower / Math.max(0.05, Math.min(found.downSeconds, found.upSeconds));

  // The plié that shows the difference best, in the direction that is described.
  const upIsSlower = found.upSeconds >= found.downSeconds;
  const lean = plies.map((p) => {
    const down = Math.max(50, p.bottomStartMs - p.startMs);
    const up = Math.max(50, p.endMs - p.bottomEndMs);
    return upIsSlower ? up / down : down / up;
  });
  const furthest = lean.indexOf(Math.max(...lean));

  const values: Record<Focus, number> = {
    keep_depth: found.depthLost,
    same_depth: found.depthRange,
    tempo: found.tempoRange,
    way_up: ratio,
  };
  const words: Record<Focus, { steady: string; focus: string; examples: number[] }> = {
    keep_depth: {
      steady: "Your last pliés were as deep as your first.",
      focus: `Your last pliés were ${deg(found.depthLost)} shallower than your first.`,
      examples: [0, plies.length - 1],
    },
    same_depth: {
      steady: `Your depth was steady: the deepest and shallowest differed by ${deg(found.depthRange)}.`,
      focus: `Your deepest plié bent ${deg(found.depthRange)} more than your shallowest.`,
      examples: ends(depths),
    },
    tempo: {
      steady: `Your tempo was steady, at about ${sec(found.seconds)} for each plié.`,
      focus: `Your slowest plié took ${sec(Math.max(...times) / 1000)} and your quickest ${sec(Math.min(...times) / 1000)}.`,
      examples: ends(times),
    },
    way_up: {
      steady: `Going down (${sec(found.downSeconds)}) and coming up (${sec(found.upSeconds)}) took about the same time.`,
      focus: `You usually took ${sec(found.downSeconds)} to go down and ${sec(found.upSeconds)} to come up.`,
      examples: [furthest],
    },
  };
  const all = FOCUSES.flatMap((focus): Observation[] => {
    const { steady, mention, severe } = RULES[focus];
    const value = values[focus];
    const { examples } = words[focus];
    if (value >= mention) {
      return [
        {
          focus,
          kind: "focus",
          severity: Math.min(1, (value - mention) / (severe - mention)),
          value,
          text: words[focus].focus,
          suggestion: FOCUS_TEXT[focus].suggestion,
          examples,
        },
      ];
    }
    // Getting deeper is a change too, so it is not praised as keeping the depth.
    if (Math.abs(value) > steady) return [];
    return [
      { focus, kind: "steady", severity: 0, value, text: words[focus].steady, suggestion: "", examples },
    ];
  });
  // Losing depth also makes the depths differ. Saying both would count one thing twice.
  const lost = all.some((o) => o.focus === "keep_depth" && o.kind === "focus");
  return all.filter((o) => !(lost && o.focus === "same_depth"));
}

/** From 0 to 1: how much this deserves the dancer's attention first. */
export function priority(severity: number, recurrence: number, isGoal: boolean): number {
  return (
    WEIGHTS.severity * severity + WEIGHTS.recurrence * recurrence + WEIGHTS.goal * (isGoal ? 1 : 0)
  );
}

export interface Feedback {
  steady: Observation[];
  focuses: Observation[];
}

/** The few things to show after an attempt, the most important first. */
export function giveFeedback(plies: Plie[], goal: string | null): Feedback {
  const wanted = focusOfGoal(goal);
  const ranked = observe(plies).sort(
    (a, b) =>
      priority(b.severity, 0, b.focus === wanted) - priority(a.severity, 0, a.focus === wanted),
  );
  return {
    steady: ranked.filter((o) => o.kind === "steady").slice(0, 2),
    focuses: ranked.filter((o) => o.kind === "focus").slice(0, 2),
  };
}

/** How two attempts differ, without saying which was better or why. */
export function changes(before: Plie[], now: Plie[]): string[] {
  const [a, b] = [measure(before), measure(now)];
  if (!a || !b) return [];
  const lines: string[] = [];
  if (Math.abs(b.depthRange - a.depthRange) >= 5) {
    lines.push(
      `Your pliés differed in depth by ${deg(b.depthRange)}. Last time it was ${deg(a.depthRange)}.`,
    );
  }
  if (Math.abs(b.tempoRange - a.tempoRange) >= 0.15) {
    const share = (value: number) => `${Math.round(value * 100)}%`;
    lines.push(
      `Their length differed by ${share(b.tempoRange)}. Last time it was ${share(a.tempoRange)}.`,
    );
  }
  if (Math.abs(b.depth - a.depth) >= 10) {
    lines.push(
      `Your usual knee bend was ${deg(b.depth)}. Last time it was ${deg(a.depth)}. Moving the camera also changes this number.`,
    );
  }
  return lines;
}
