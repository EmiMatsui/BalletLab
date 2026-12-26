/**
 * Dynamic Time Warping: matches two movements moment by moment, even if one is slower.
 *
 * Time and memory are O(n × band), where n is the number of points.
 */

export interface Curve {
  /** Milliseconds, increasing. */
  ms: number[];
  value: number[];
}

export interface Alignment {
  /** Pairs of positions, from the first of both to the last of both. */
  path: [number, number][];
  /** The average difference between matched moments. */
  meanDifference: number;
}

/** The curve at evenly spaced moments, so that both have the same number of points. */
export function resample({ ms, value }: Curve, points: number): Curve {
  const first = ms[0] ?? 0;
  const length = (ms.at(-1) ?? 0) - first;
  const result: Curve = { ms: [], value: [] };
  let at = 0;
  for (let i = 0; i < points; i++) {
    const t = first + (length * i) / (points - 1);
    while (at < ms.length - 2 && (ms[at + 1] ?? Infinity) < t) at++;
    const [t0 = t, t1 = t] = [ms[at], ms[at + 1]];
    const [v0 = NaN, v1 = v0] = [value[at], value[at + 1]];
    result.ms.push(t);
    result.value.push(v0 + (t1 > t0 ? (t - t0) / (t1 - t0) : 0) * (v1 - v0));
  }
  return result;
}

/**
 * `band` is how far, as a share of the whole, a moment may be from its match. It
 * follows the share of each movement that has passed, so different lengths still align.
 * Null if there is too little to align or some of it is missing.
 */
export function align(a: number[], b: number[], band = 0.25): Alignment | null {
  const [n, m] = [a.length, b.length];
  if (n < 2 || m < 2 || ![...a, ...b].every(Number.isFinite)) return null;
  // At least wide enough that neighbouring rows overlap, or no path could exist.
  const width = Math.max(Math.ceil(band * m), Math.ceil(m / n), 1);
  const middle = (i: number) => Math.round((i * (m - 1)) / (n - 1));
  const rows: { from: number; cost: number[]; step: number[] }[] = [];
  const costAt = (i: number, j: number) => {
    const row = rows[i];
    return row?.cost[j - row.from] ?? Infinity;
  };
  for (let i = 0; i < n; i++) {
    const from = Math.max(0, middle(i) - width);
    const to = Math.min(m - 1, middle(i) + width);
    const row = { from, cost: [] as number[], step: [] as number[] };
    rows.push(row);
    for (let j = from; j <= to; j++) {
      const difference = Math.abs((a[i] ?? NaN) - (b[j] ?? NaN));
      // Both move on, only a moves on, only b moves on. Both is preferred when equal.
      const ways = [costAt(i - 1, j - 1), costAt(i - 1, j), costAt(i, j - 1)];
      const cheapest = Math.min(...ways);
      row.cost.push(difference + (i === 0 && j === 0 ? 0 : cheapest));
      row.step.push(ways.indexOf(cheapest));
    }
  }
  if (!Number.isFinite(costAt(n - 1, m - 1))) return null;

  const path: [number, number][] = [];
  let [i, j] = [n - 1, m - 1];
  for (;;) {
    path.push([i, j]);
    if (i === 0 && j === 0) break;
    const row = rows[i];
    const step = row?.step[j - row.from];
    if (step !== 2) i--;
    if (step !== 1) j--;
  }
  path.reverse();
  const sum = path.reduce((all, [x, y]) => all + Math.abs((a[x] ?? NaN) - (b[y] ?? NaN)), 0);
  return { path, meanDifference: sum / path.length };
}
