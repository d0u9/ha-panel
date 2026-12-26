import { formatValue } from "../../binding/state";
import labels from "./en.json";
import {
  intervalAt,
  type numericBounds,
  type PlotSeries,
  plotInsets,
  pointAt,
  valueFraction,
} from "./series";

function coordinate(fraction: number, insetStart: number, insetEnd: number) {
  return `calc(${fraction * 100}% + ${insetStart * (1 - fraction) - insetEnd * fraction}px)`;
}

function CursorReadings({
  left,
  time,
  end,
  series,
  unit,
}: {
  left: string;
  time: number;
  end: number;
  series: readonly PlotSeries[];
  unit?: string;
}) {
  const date = new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
  });
  return (
    <div
      role="tooltip"
      className="history-preview absolute top-0 w-max max-w-full border border-divider bg-surface px-2.5 py-1.5 text-xs"
      style={{ left: `clamp(0px, calc(${left} - 76px), calc(100% - 152px))` }}
    >
      <time className="block text-muted tabular-nums" dateTime={new Date(time).toISOString()}>
        {date.format(time)}
      </time>
      {series.map(({ id, name, intervals }) => {
        const reading = intervalAt(intervals, time, end)?.reading;
        const label = reading
          ? formatValue(reading.value, reading.kind === "numeric" ? unit : undefined)
          : labels.noRecordedState;
        return (
          <span key={id} className="block font-semibold tabular-nums">
            {series.length > 1 && `${name}: `}
            {label}
          </span>
        );
      })}
    </div>
  );
}

/** Moves from one recorded point to the next; `share` is where the pointer is, from 0 to 1. */
export function ChartCursor({
  share,
  start,
  end,
  series,
  bounds,
  unit,
  leftInset,
}: {
  share: number;
  start: number;
  end: number;
  series: readonly PlotSeries[];
  bounds?: ReturnType<typeof numericBounds>;
  unit?: string;
  leftInset: number;
}) {
  const time = pointAt(series, start + (end - start) * share, end, Boolean(bounds));
  if (time === undefined) return null;
  const interval = series.length === 1 ? intervalAt(series[0].intervals, time, end) : undefined;
  const value = interval?.reading.kind === "numeric" ? interval.reading.value : undefined;
  const x = coordinate((time - start) / (end - start), leftInset, plotInsets.right);
  const y =
    bounds && value !== undefined
      ? coordinate(valueFraction(value, bounds), plotInsets.top, plotInsets.bottom)
      : undefined;
  return (
    <div className="pointer-events-none absolute inset-0">
      <div
        className="absolute border-l border-dashed border-accent/70"
        style={{ left: x, top: plotInsets.top, bottom: plotInsets.bottom }}
      />
      {y && (
        <>
          <div
            className="absolute border-t border-dashed border-accent/45"
            style={{ top: y, left: leftInset, right: plotInsets.right }}
          />
          <div
            className="absolute size-2 -translate-1/2 chart-cursor-dot border border-surface bg-accent"
            style={{ left: x, top: y }}
          />
        </>
      )}
      <CursorReadings {...{ left: x, time, end, series, unit }} />
    </div>
  );
}
