/**
 * Chooses what to practise next from saved results. The same history always gives
 * the same answer, and nothing is stored: deleting the results deletes the advice.
 */
import type { ProgressItem } from "../../services/api";
import { fromSaved } from "../results/saved";
import { type Focus, focusOfGoal, measure, type Measures, observe, priority } from "./feedback";

/** Older attempts say less about what to do now. */
export const RECENT = 10;
/** Each attempt counts this much less than the one after it. */
const FADING = 0.85;

export interface Entry {
  sessionId: string;
  ordinal: number;
  practicedAt: string;
  measures: Measures;
  focuses: { focus: Focus; severity: number }[];
}

export interface History {
  /** Newest first, and all measured in the same way. */
  entries: Entry[];
  /** Left out because they were measured differently. */
  incompatible: number;
  /** Left out because they had too few pliés. */
  tooShort: number;
}

/**
 * Only results measured in the same way can be compared. The calculations and the
 * model must be the newest ones used. Among those, the legs seen most often lately
 * are chosen, so that one video from the side does not hide everything else.
 */
export function comparable(items: ProgressItem[]): History {
  const way = ({ analysis: a }: ProgressItem) =>
    [a.execution_mode, a.engine_version, a.model_version].join("|");
  const long = items.filter((item) => item.analysis.repetitions.length >= 3);
  const newest = long[0];
  const current = long.filter((item) => newest && way(item) === way(newest));
  const lately = current.slice(0, RECENT).map((item) => item.analysis.legs);
  const times = (legs: string | undefined) => lately.filter((other) => other === legs).length;
  // Newest first, and only a larger number replaces it, so a tie goes to the newest.
  const usual = lately.reduce((best, legs) => (times(legs) > times(best) ? legs : best), lately[0]);
  const same = current.filter((item) => item.analysis.legs === usual);
  const entries = same.flatMap((item): Entry[] => {
    const plies = fromSaved(item.analysis).repetitions;
    const measures = measure(plies);
    if (!measures) return [];
    return [
      {
        sessionId: item.session_id,
        ordinal: item.attempt_ordinal,
        practicedAt: item.practiced_at,
        measures,
        focuses: observe(plies)
          .filter((o) => o.kind === "focus")
          .map(({ focus, severity }) => ({ focus, severity })),
      },
    ];
  });
  return {
    entries,
    incompatible: long.length - same.length,
    tooShort: items.length - long.length,
  };
}

export interface Candidate {
  focus: Focus;
  /** Attempts among the recent ones that showed it. */
  seenIn: Entry[];
  score: number;
}

export type Advice =
  | { kind: "start"; focus: Focus | null }
  | { kind: "steady"; looked: number }
  | {
      kind: "focus";
      best: Candidate;
      alternative: Candidate | null;
      looked: number;
      /** With fewer than three attempts, a pattern could be chance. */
      early: boolean;
    };

export function recommend(entries: Entry[], goals: string[]): Advice {
  const wanted = goals.map(focusOfGoal).filter((focus) => focus !== null);
  const recent = entries.slice(0, RECENT);
  if (recent.length === 0) return { kind: "start", focus: wanted[0] ?? null };

  const total = recent.reduce((sum, _, i) => sum + FADING ** i, 0);
  const seen = [...new Set(recent.flatMap((entry) => entry.focuses.map((f) => f.focus)))];
  const candidates = seen
    .map((focus): Candidate => {
      let share = 0;
      let severity = 0;
      const seenIn: Entry[] = [];
      recent.forEach((entry, i) => {
        const found = entry.focuses.find((f) => f.focus === focus);
        if (!found) return;
        const weight = FADING ** i;
        share += weight;
        severity += weight * found.severity;
        seenIn.push(entry);
      });
      return {
        focus,
        seenIn,
        score: priority(severity / share, share / total, wanted.includes(focus)),
      };
    })
    .sort((a, b) => b.score - a.score || a.focus.localeCompare(b.focus));
  const [best, alternative = null] = candidates;
  if (!best) return { kind: "steady", looked: recent.length };
  return { kind: "focus", best, alternative, looked: recent.length, early: recent.length < 3 };
}
