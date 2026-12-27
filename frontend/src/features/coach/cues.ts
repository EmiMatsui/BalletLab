/** Decides what to say while the dancer is moving. Time is passed in, so tests need not wait. */
import { median } from "../motion/cycles";
import { type Focus, focusOfGoal, type Plie } from "./feedback";

/** Times are in milliseconds. */
export const CUES = {
  /** Between any two remarks. Counting is not a remark. */
  anyRemark: 4000,
  /** Before the same remark again. */
  sameRemark: 12_000,
  /** How long the legs must be out of sight before it is mentioned. */
  hidden: 1500,
  /** Degrees shallower than the usual plié so far. */
  shallower: 12,
  /** Share of the usual length so far. */
  quicker: 0.65,
};

export interface Cue {
  count: number;
  text: string;
}

type Remark = "hidden" | "shallower" | "quicker";

export function createCues(goal: string | null) {
  const wanted = focusOfGoal(goal);
  const lastSaid = new Map<Remark, number>();
  let counted = 0;
  let lastRemark = -Infinity;
  let hiddenSince: number | null = null;

  const allowed = (remark: Remark, now: number) =>
    now - lastRemark >= CUES.anyRemark &&
    now - (lastSaid.get(remark) ?? -Infinity) >= CUES.sameRemark;
  const said = (remark: Remark, now: number) => {
    lastRemark = now;
    lastSaid.set(remark, now);
  };

  /** Call it often, with every plié found so far. Returns something only when it is new. */
  return (plies: Plie[], legsVisible: boolean, now: number): Cue | null => {
    if (legsVisible) hiddenSince = null;
    else hiddenSince ??= now;

    const latest = plies.at(-1);
    if (latest && plies.length > counted) {
      counted = plies.length;
      const before = plies.slice(0, -1);
      const length = (plie: Plie) => plie.endMs - plie.startMs;
      const remarks: { remark: Remark; focus: Focus; text: string; applies: boolean }[] = [
        {
          remark: "shallower",
          focus: "same_depth",
          text: "A little shallower that time.",
          applies: latest.maxBendDeg <= median(before.map((p) => p.maxBendDeg)) - CUES.shallower,
        },
        {
          remark: "quicker",
          focus: "tempo",
          text: "Quicker that time.",
          applies: length(latest) <= median(before.map(length)) * CUES.quicker,
        },
      ];
      // One remark at most. The one about the goal goes first.
      const best = remarks
        .filter(({ remark, applies }) => before.length >= 2 && applies && allowed(remark, now))
        .sort((a, b) => Number(b.focus === wanted) - Number(a.focus === wanted))[0];
      if (best) said(best.remark, now);
      return { count: counted, text: best?.text ?? "" };
    }
    if (hiddenSince !== null && now - hiddenSince >= CUES.hidden && allowed("hidden", now)) {
      said("hidden", now);
      return { count: counted, text: "I can't see your legs. Step back a little." };
    }
    return null;
  };
}
