import type { BoundHistorySample, StateValue } from "../../binding/state";

export interface Interval {
  start: number;
  end: number;
  reading: StateValue;
}

export function historyIntervals(
  samples: readonly BoundHistorySample[],
  start: number,
  end: number,
) {
  return samples.flatMap((sample, index): Interval[] => {
    const left = Math.max(start, sample.time);
    const right = Math.min(end, samples[index + 1]?.time ?? end);
    return left < right && sample.reading
      ? [{ start: left, end: right, reading: sample.reading }]
      : [];
  });
}

export function numericBounds(intervals: readonly Interval[]) {
  let min = Infinity;
  let max = -Infinity;
  for (const interval of intervals) {
    if (interval.reading.kind !== "numeric") return undefined;
    const value = interval.reading.value;
    min = Math.min(min, value);
    max = Math.max(max, value);
  }
  return Number.isFinite(min) ? { min, max } : undefined;
}

export interface ChartFrame {
  context: CanvasRenderingContext2D;
  intervals: readonly Interval[];
  start: number;
  end: number;
  width: number;
  height: number;
  compact: boolean;
  sparkline: boolean;
  timeLabels: boolean;
  left: number;
  bounds?: ReturnType<typeof numericBounds>;
  unit?: string;
  colors: { accent: string; divider: string; muted: string; inactive: string };
  fonts: { micro: string; caption: string; small: string };
}

export function position(time: number, frame: ChartFrame, left: number) {
  return (
    left +
    ((time - frame.start) / (frame.end - frame.start)) * (frame.width - left - plotInsets.right)
  );
}

export function intervalAt(intervals: readonly Interval[], time: number, end: number) {
  return intervals.find(
    (interval) =>
      interval.start <= time && (time < interval.end || (time === end && interval.end === end)),
  );
}

export function valueFraction(value: number, bounds: { min: number; max: number }) {
  return bounds.min === bounds.max ? 0.5 : (bounds.max - value) / (bounds.max - bounds.min);
}

export const plotInsets = { top: 12, right: 8, bottom: 24 } as const;

export function plotLeft(numeric: boolean, compact: boolean) {
  if (!numeric) return plotInsets.right;
  return compact ? 28 : 56;
}
