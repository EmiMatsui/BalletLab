import { expect, test } from "vitest";
import { align, resample } from "./align";

/** The textbook version, with no band: slow, but plainly right. */
function simple(a: number[], b: number[]) {
  const cost = a.map(() => b.map(() => Infinity));
  a.forEach((x, i) =>
    b.forEach((y, j) => {
      const best = i || j
        ? Math.min(cost[i - 1]?.[j - 1] ?? Infinity, cost[i - 1]?.[j] ?? Infinity, cost[i]?.[j - 1] ?? Infinity)
        : 0;
      (cost[i] as number[])[j] = Math.abs(x - y) + best;
    }),
  );
  return cost.at(-1)?.at(-1) ?? NaN;
}
const bump = (n: number, peak: number, depth = 60) =>
  Array.from({ length: n }, (_, i) => {
    const t = i / (n - 1);
    return depth * (t < peak ? t / peak : (1 - t) / (1 - peak));
  });

test("a movement matches itself exactly", () => {
  const a = bump(20, 0.5);
  const found = align(a, a);
  expect(found?.meanDifference).toBe(0);
  expect(found?.path).toEqual(a.map((_, i) => [i, i]));
});

test("a wide band gives the textbook answer, for different lengths too", () => {
  for (const [a, b] of [
    [bump(20, 0.3), bump(31, 0.6)],
    [bump(17, 0.5, 90), bump(9, 0.4)],
    [[0, 3, 1, 4, 1, 5], [2, 7, 1, 8]],
  ] as const) {
    const found = align([...a], [...b], 1);
    const total = (found?.meanDifference ?? NaN) * (found?.path.length ?? NaN);
    expect(total).toBeCloseTo(simple([...a], [...b]), 9);
  }
});

test("the path starts and ends together and never goes back", () => {
  const path = align(bump(40, 0.3), bump(25, 0.7))?.path ?? [];
  expect(path[0]).toEqual([0, 0]);
  expect(path.at(-1)).toEqual([39, 24]);
  path.slice(1).forEach(([i, j], n) => {
    const [x, y] = path[n] ?? [NaN, NaN];
    expect([[0, 1], [1, 0], [1, 1]]).toContainEqual([i - x, j - y]);
  });
});

test("different timing disappears, and different depth does not", () => {
  const largest = (a: number[], b: number[]) =>
    Math.max(...(align(a, b)?.path ?? []).map(([i, j]) => Math.abs((a[i] ?? 0) - (b[j] ?? 0))));
  expect(largest(bump(60, 0.4), bump(60, 0.55))).toBeLessThan(5);
  // Matching hides part of it on the way down and up, but not at the bottom.
  expect(largest(bump(60, 0.4, 60), bump(60, 0.4, 90))).toBeGreaterThan(28);
});

test("the band limits how far moments may be moved", () => {
  const path = align(bump(50, 0.1), bump(50, 0.9), 0.1)?.path ?? [];
  expect(Math.max(...path.map(([i, j]) => Math.abs(i - j)))).toBeLessThanOrEqual(5);
});

test("very different lengths still align, and missing data does not", () => {
  expect(align(bump(3, 0.5), bump(200, 0.5), 0.01)).not.toBeNull();
  expect(align(bump(200, 0.5), bump(3, 0.5), 0.01)).not.toBeNull();
  expect(align([1], [1, 2])).toBeNull();
  expect(align([1, NaN, 2], [1, 2, 3])).toBeNull();
});

test("resampling uses the real times", () => {
  const { ms, value } = resample({ ms: [100, 200, 500], value: [0, 10, 40] }, 5);
  expect(ms).toEqual([100, 200, 300, 400, 500]);
  expect(value).toEqual([0, 10, 20, 30, 40]);
});
