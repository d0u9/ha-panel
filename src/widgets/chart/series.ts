import type { StateValue } from "../../core/entity";
import type { HistorySample } from "../../core/history";

export interface Interval {
  start: number;
  end: number;
  reading: StateValue;
}

export function historyIntervals(samples: readonly HistorySample[], start: number, end: number) {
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

export interface HistorySeries {
  id: string;
  name: string;
  samples: readonly HistorySample[];
}

export interface PlotSeries {
  id: string;
  name: string;
  intervals: readonly Interval[];
}

export function prepareSeries(series: readonly HistorySeries[], start: number, end: number) {
  return series.map(({ id, name, samples }) => ({
    id,
    name,
    intervals: historyIntervals(samples, start, end),
  }));
}

export function seriesBounds(series: readonly PlotSeries[]) {
  return numericBounds(series.flatMap(({ intervals }) => intervals));
}

export function plotGroups(series: readonly PlotSeries[]) {
  const numeric = series.filter(({ intervals }) => numericBounds(intervals) !== undefined);
  const other = series.filter((entry) => !numeric.includes(entry));
  const empty = other.filter(({ intervals }) => !intervals.length);
  const comparison = numeric.length ? [...numeric, ...empty] : [];
  return [
    ...(comparison.length ? [{ series: comparison, bounds: seriesBounds(comparison) }] : []),
    ...other
      .filter((entry) => !comparison.includes(entry))
      .map((entry) => ({
        series: [entry],
        bounds: undefined,
      })),
  ];
}

const dashes: readonly (readonly number[])[] = [[], [7, 4], [2, 3], [10, 3, 2, 3], [4, 2], [12, 5]];

/** Lines differ in their dashes as well as in colour, for those who cannot tell the colours apart. */
export function seriesDash(index: number): readonly number[] {
  // Shifted by one in each round of colours, so that no colour meets the same dashes again.
  return dashes[(index + Math.floor(index / dashes.length)) % dashes.length];
}

export interface ChartFrame {
  context: CanvasRenderingContext2D;
  series: readonly PlotSeries[];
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
  colors: {
    accent: string;
    divider: string;
    muted: string;
    inactive: string;
    series: readonly string[];
  };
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

/**
 * The time of the recorded point that a cursor at `time` shows: on lines the nearest one, on a
 * timeline the start of the state under the cursor.
 */
export function pointAt(series: readonly PlotSeries[], time: number, end: number, lines: boolean) {
  const intervals = series.flatMap((entry) => entry.intervals);
  const state = lines ? undefined : intervalAt(intervals, time, end);
  if (state) return state.start;
  let nearest: number | undefined;
  for (const { start } of intervals) {
    if (nearest === undefined || Math.abs(start - time) < Math.abs(nearest - time)) nearest = start;
  }
  return nearest;
}

export function valueFraction(value: number, bounds: { min: number; max: number }) {
  return bounds.min === bounds.max ? 0.5 : (bounds.max - value) / (bounds.max - bounds.min);
}

export const plotInsets = { top: 12, right: 8, bottom: 24 } as const;

// ponytail: label width is estimated from character count, not measured; measure with the
// canvas font if labels still clip.
const labelCharWidth = { compact: 5.5, full: 7 } as const;

/** Left inset wide enough for the longest value label, never narrower than the default. */
export function plotLeft(numeric: boolean, compact: boolean, labels: readonly string[] = []) {
  if (!numeric) return plotInsets.right;
  const longest = Math.max(0, ...labels.map((label) => label.length));
  const width = longest * labelCharWidth[compact ? "compact" : "full"] + 10;
  return Math.ceil(Math.max(compact ? 28 : 56, width));
}

/** How many time labels fit side by side: the outer ones sit inside the plot, the others are centred. */
export function timeTicks(plotWidth: number, labelWidth: number) {
  const gap = 8;
  return Math.min(5, Math.max(2, 1 + Math.floor(plotWidth / (labelWidth * 1.5 + gap))));
}
