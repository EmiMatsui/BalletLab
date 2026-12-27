/**
 * Finds movements that leave a resting position and come back to it, in one number
 * that changes over time: a knee bend, the height of a leg, or the height of the heels.
 * Every movement uses this. What the number means is decided elsewhere.
 */
export interface Sample<T> {
  ms: number;
  value: number;
  /** What else was measured at this moment. */
  at: T;
}

/** Never empty, which the type records so that the first and last always exist. */
export type Samples<T> = [Sample<T>, ...Sample<T>[]];

export interface CycleSettings {
  maxGapMs: number;
  smoothingMs: number;
  /** How long to rest before a movement can be recognized. */
  restMs: number;
  /** Above the resting value. Leaving takes more than returning, so noise cannot flicker. */
  leave: number;
  back: number;
  minHeight: number;
  minDurationMs: number;
  /** The peak is everything this close to the highest value. */
  peakBand: number;
  /** Going back and forth by more than this is not one movement. */
  maxReversal: number;
}

export interface Cycle<T> {
  all: Samples<T>;
  peak: Samples<T>;
  /** The moment of the highest value. */
  top: Sample<T>;
  highest: number;
}

export function last<T>(samples: Samples<T>): Sample<T> {
  return samples[samples.length - 1] ?? samples[0];
}

export function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const half = Math.floor(sorted.length / 2);
  const upper = sorted[half] ?? NaN;
  return sorted.length % 2 ? upper : ((sorted[half - 1] ?? NaN) + upper) / 2;
}

/** Break at long gaps. Across a short one, the real timestamps are enough. */
export function split<T>(samples: Samples<T>, maxGapMs: number): Samples<T>[] {
  let piece: Samples<T> = [samples[0]];
  const pieces = [piece];
  for (const sample of samples.slice(1)) {
    if (sample.ms - last(piece).ms > maxGapMs) {
      piece = [sample];
      pieces.push(piece);
    } else {
      piece.push(sample);
    }
  }
  return pieces;
}

/** A median by time, so the effect is the same at every frame rate. */
export function smooth<T>(piece: Samples<T>, reach: number): Samples<T> {
  return piece.map((sample) => ({
    ...sample,
    value: median(
      piece
        .filter(({ ms }) => ms >= sample.ms - reach && ms <= sample.ms + reach)
        .map(({ value }) => value),
    ),
  })) as Samples<T>;
}

/** Smoothed pieces that are long enough to use, and nearly the lowest value in them. */
export function prepare<T>(samples: Samples<T>, settings: CycleSettings) {
  const pieces = split(samples, settings.maxGapMs)
    .map((piece) => smooth(piece, settings.smoothingMs))
    .filter((piece) => last(piece).ms - piece[0].ms >= settings.restMs);
  const values = pieces.flatMap((piece) => piece.map(({ value }) => value)).sort((a, b) => a - b);
  return { pieces, rest: values[Math.floor(values.length / 20)] ?? null };
}

/**
 * Follow one piece through unknown, resting and moving. `accept` can refuse a
 * movement, which then stays unknown, like everything that is not reported.
 */
export function walk<T>(
  piece: Samples<T>,
  rest: number,
  settings: CycleSettings,
  accept: (cycle: Cycle<T>) => void,
  rested: (startMs: number, endMs: number) => void = () => undefined,
) {
  let began: Sample<T> | null = null; // where the current stretch of rest began
  let ready = false; // rested long enough to trust what follows
  let stood = piece[0]; // the latest sample at the resting height
  let movement: Samples<T> = [stood]; // everything since then
  for (const sample of piece) {
    if (sample !== piece[0]) movement.push(sample);
    if (sample.value > rest + settings.back) {
      if (!ready) began = null;
      continue;
    }
    began ??= sample;
    if (ready && Math.max(...movement.map((s) => s.value)) > rest + settings.leave) {
      rested(began.ms, stood.ms);
      began = sample;
      const cycle = divide(movement, rest, settings);
      if (cycle) accept(cycle);
    }
    stood = sample;
    movement = [sample];
    ready ||= sample.ms - began.ms >= settings.restMs;
  }
  if (ready && began) rested(began.ms, stood.ms);
}

/** Find the peak of one movement, from rest to rest, or refuse it. */
function divide<T>(all: Samples<T>, rest: number, settings: CycleSettings): Cycle<T> | null {
  const values = all.map((sample) => sample.value);
  const highest = Math.max(...values);
  if (highest - rest < settings.minHeight || last(all).ms - all[0].ms < settings.minDurationMs) {
    return null;
  }
  const top = values.indexOf(highest);
  // Leaving and returning should each go one way, apart from small wobbles.
  const leaving = reversal(values.slice(0, top + 1));
  const returning = reversal(values.slice(top).reverse());
  if (Math.max(leaving, returning) > settings.maxReversal) return null;
  const near = (value: number) => value >= highest - settings.peakBand;
  const peak = all.slice(values.findIndex(near), values.findLastIndex(near) + 1) as Samples<T>;
  return { all, peak, top: all[top] ?? all[0], highest };
}

/** The largest drop in a series that should only rise. */
function reversal(rising: number[]): number {
  let highest = -Infinity;
  let drop = 0;
  for (const value of rising) {
    highest = Math.max(highest, value);
    drop = Math.max(drop, highest - value);
  }
  return drop;
}
