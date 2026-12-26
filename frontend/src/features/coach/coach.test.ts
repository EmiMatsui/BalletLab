import { expect, test } from "vitest";
import type { ProgressItem } from "../../services/api";
import { createCues, CUES } from "./cues";
import { changes, describeFocus, type Focus, focusOfGoal, giveFeedback, measure, observe, type Plie } from "./feedback";
import { comparable, recommend } from "./recommend";

/** Pliés given as [degrees, seconds down, seconds up], with a second of standing between. */
function set(...all: [number, number, number][]): Plie[] {
  let at = 1000;
  return all.map(([maxBendDeg, down, up]) => {
    const startMs = at;
    const bottomStartMs = startMs + down * 1000;
    const bottomEndMs = bottomStartMs + 200;
    const endMs = bottomEndMs + up * 1000;
    at = endMs + 1000;
    return { startMs, bottomStartMs, bottomEndMs, endMs, maxBendDeg };
  });
}
const even: [number, number, number] = [60, 1, 1];
const steady = set(even, even, even, even);
const focuses = (plies: Plie[]) =>
  observe(plies).filter((o) => o.kind === "focus").map((o) => o.focus);

test("too few pliés give no feedback at all", () => {
  expect(observe(set([30, 1, 1], [90, 3, 1]))).toEqual([]);
  expect(measure([])).toBeNull();
});

test("steady pliés are praised and nothing is corrected", () => {
  const { steady: good, focuses: bad } = giveFeedback(steady, null);
  expect(bad).toEqual([]);
  expect(good).toHaveLength(2);
});

test("each difference is noticed by itself, with its numbers", () => {
  expect(focuses(set([60, 1, 1], [80, 1, 1], [58, 1, 1], [60, 1, 1]))).toEqual(["same_depth"]);
  expect(focuses(set([80, 1, 1], [75, 1, 1], [60, 1, 1]))).toEqual(["keep_depth"]);
  expect(focuses(set([60, 1, 1], [60, 1.5, 1.5], [60, 1, 1]))).toEqual(["tempo"]);
  expect(focuses(set([60, 1, 2], [60, 1, 2], [60, 1, 2]))).toEqual(["way_up"]);
  const [seen] = observe(set([60, 1, 1], [80, 1, 1], [58, 1, 1], [60, 1, 1]));
  expect(seen).toMatchObject({ focus: "keep_depth", kind: "steady" });
  const text = observe(set([60, 1, 1], [80, 1, 1], [58, 1, 1], [60, 1, 1]))[1];
  expect(text?.text).toContain("about 20°");
  expect(text?.examples).toEqual([1, 2]);
});

test("the plié that is shown fits the sentence", () => {
  const wayUp = (plies: Plie[]) => observe(plies).find((o) => o.focus === "way_up");
  expect(wayUp(set([60, 1, 1], [60, 1, 2], [60, 1, 3]))?.examples).toEqual([2]);
  expect(wayUp(set([60, 1, 1], [60, 2.5, 1], [60, 2, 1]))?.examples).toEqual([1]);
});

test("getting deeper is neither losing depth nor keeping it", () => {
  const seen = observe(set([60, 1, 1], [65, 1, 1], [70, 1, 1]));
  expect(seen.map((o) => o.focus)).not.toContain("keep_depth");
});

test("a difference must be large enough to mention", () => {
  expect(focuses(set([60, 1, 1], [71, 1, 1], [60, 1, 1]))).toEqual([]);
  expect(focuses(set([60, 1, 1], [72, 1, 1], [60, 1, 1]))).toEqual(["same_depth"]);
});

test("the goal decides between similar differences, and only two are shown", () => {
  const mixed = set([60, 1, 1.7], [76, 1, 1.7], [60, 1.7, 2.6], [60, 1, 1.7]);
  expect(focuses(mixed)).toEqual(["same_depth", "tempo", "way_up"]);
  for (const [goal, focus] of [
    ["Hold the same depth", "same_depth"],
    ["Follow the music", "tempo"],
    ["More control", "way_up"],
  ]) {
    const shown = giveFeedback(mixed, goal ?? null).focuses;
    expect(shown[0]?.focus).toBe(focus);
    expect(shown).toHaveLength(2);
  }
});

test("a goal that is not measured is not mistaken for one that is", () => {
  for (const goal of ["Keep heels down", "Turnout", "Balance", "", null]) {
    expect(focusOfGoal(goal)).toBeNull();
  }
});

test("every focus can be practised again as a goal", () => {
  for (const focus of ["keep_depth", "same_depth", "tempo", "way_up"] satisfies Focus[]) {
    expect(focusOfGoal(describeFocus(focus).goal)).toBe(focus);
  }
});

test("two attempts are compared only when both can be measured", () => {
  const uneven = set([60, 1, 1], [80, 1, 1], [60, 1, 1]);
  expect(changes(uneven, steady).join()).toContain("differed in depth by less than 5°. Last time it was about 20°");
  expect(changes(steady, steady)).toEqual([]);
  expect(changes(steady.slice(0, 2), uneven)).toEqual([]);
});

// Live cues

test("each plié is counted once", () => {
  const cue = createCues(null);
  expect(cue([], true, 0)).toBeNull();
  expect(cue(steady.slice(0, 1), true, 100)).toEqual({ count: 1, text: "" });
  expect(cue(steady.slice(0, 1), true, 200)).toBeNull();
  expect(cue(steady.slice(0, 2), true, 300)).toEqual({ count: 2, text: "" });
});

test("a remark is not repeated until some time has passed", () => {
  const cue = createCues(null);
  const plies = set(even, even, [40, 1, 1], [40, 1, 1], even, even, even, [40, 1, 1]);
  const at = (n: number, now: number) => cue(plies.slice(0, n), true, now)?.text;
  at(2, 0);
  expect(at(3, 1000)).toMatch(/shallower/);
  expect(at(4, 1000 + CUES.anyRemark)).toBe(""); // counted, but not remarked on again
  at(7, 9000);
  expect(at(8, 1000 + CUES.sameRemark)).toMatch(/shallower/);
});

test("only one remark is made, about the goal if possible", () => {
  const plies = set(even, even, [40, 0.4, 0.4]);
  const third = (goal: string | null) => {
    const cue = createCues(goal);
    cue(plies.slice(0, 2), true, 0);
    return cue(plies, true, 100)?.text;
  };
  expect(third(null)).toMatch(/shallower/);
  expect(third("Steady tempo")).toMatch(/Quicker/);
});

test("hidden legs are mentioned after a moment, not at once", () => {
  const cue = createCues(null);
  expect(cue([], false, 0)).toBeNull();
  expect(cue([], true, 1000)).toBeNull(); // seen again, so the wait starts over
  expect(cue([], false, 1100)).toBeNull();
  expect(cue([], false, 1100 + CUES.hidden)?.text).toMatch(/can't see your legs/);
  expect(cue([], false, 1200 + CUES.hidden)).toBeNull();
});

// Recommendations

const item = (plies: Plie[], changed: Partial<ProgressItem["analysis"]> = {}): ProgressItem => ({
  session_id: "s",
  attempt_ordinal: 1,
  practiced_at: "2026-12-20T10:00:00Z",
  goal: null,
  analysis: {
    id: "a",
    attempt_id: "t",
    execution_mode: "browser",
    engine_version: "1",
    model_version: "m",
    legs: "both",
    created_at: "2026-12-20T10:00:00Z",
    repetitions: plies.map((p) => ({
      start_ms: p.startMs,
      bottom_start_ms: p.bottomStartMs,
      bottom_end_ms: p.bottomEndMs,
      end_ms: p.endMs,
      max_bend_deg: p.maxBendDeg,
    })),
    ...changed,
  },
});
const unevenDepth = set([60, 1, 1], [80, 1, 1], [60, 1, 1]);
const unevenTempo = set([60, 1, 1], [60, 1.6, 1.6], [60, 1, 1]);
const advise = (all: Plie[][], goals: string[] = []) =>
  recommend(comparable(all.map((plies) => item(plies))).entries, goals);

test("one video from the side does not hide the rest", () => {
  const side = item(steady, { legs: "left" });
  const history = comparable([side, item(steady), item(steady)]);
  expect(history).toMatchObject({ incompatible: 1 });
  expect(history.entries).toHaveLength(2);
  expect(comparable([side, side, side, item(steady)]).entries).toHaveLength(3);
  expect(comparable([side, item(steady)])).toMatchObject({ incompatible: 1 }); // a tie: the newest
  // A new version of the calculations always starts afresh.
  const old = item(steady, { engine_version: "0" });
  expect(comparable([item(steady), old, old, old]).entries).toHaveLength(1);
});

test("results measured differently are left out", () => {
  const history = comparable([
    item(steady),
    item(steady, { engine_version: "0" }),
    item(steady, { model_version: "other" }),
    item(steady, { legs: "left" }),
    item(steady.slice(0, 2)),
    item(steady),
  ]);
  expect(history).toMatchObject({ incompatible: 3, tooShort: 1 });
  expect(history.entries).toHaveLength(2);
});

test("without history, the dancer's own goal is the starting point", () => {
  expect(advise([])).toEqual({ kind: "start", focus: null });
  expect(advise([], ["Turnout", "Steady tempo"])).toEqual({ kind: "start", focus: "tempo" });
});

test("what keeps coming back is recommended, with its evidence", () => {
  const advice = advise([unevenDepth, unevenTempo, unevenDepth, unevenDepth]);
  expect(advice).toMatchObject({
    kind: "focus",
    best: { focus: "same_depth" },
    alternative: { focus: "tempo" },
    looked: 4,
    early: false,
  });
  expect(advice.kind === "focus" && advice.best.seenIn).toHaveLength(3);
});

test("recent attempts and the goal count for more", () => {
  const best = (all: Plie[][], goals?: string[]) => {
    const advice = advise(all, goals);
    return advice.kind === "focus" ? advice.best.focus : advice.kind;
  };
  expect(best([unevenDepth, unevenTempo])).toBe("same_depth");
  expect(best([unevenDepth, unevenTempo], ["Steady tempo"])).toBe("tempo");
  expect(best([steady, steady])).toBe("steady");
  // More than ten attempts ago no longer matters.
  expect(best([...Array<Plie[]>(10).fill(steady), unevenDepth])).toBe("steady");
});

test("few attempts are called early", () => {
  expect(advise([unevenDepth, unevenDepth])).toMatchObject({ early: true });
});
