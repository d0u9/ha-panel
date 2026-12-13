import { formatValue, numericState } from "../../binding/state";
import { type Interval, intervalAt, type numericBounds, plotInsets, valueFraction } from "./series";

function coordinate(fraction: number, insetStart: number, insetEnd: number) {
  return `calc(${fraction * 100}% + ${insetStart * (1 - fraction) - insetEnd * fraction}px)`;
}

export function ChartCursor({
  fraction,
  time,
  end,
  intervals,
  bounds,
  unit,
  leftInset,
}: {
  fraction: number;
  time: number;
  end: number;
  intervals: readonly Interval[];
  bounds?: ReturnType<typeof numericBounds>;
  unit?: string;
  leftInset: number;
}) {
  const interval = intervalAt(intervals, time, end);
  const value = interval && numericState(interval.state);
  const x = coordinate(fraction, leftInset, plotInsets.right);
  const y =
    bounds && value !== undefined
      ? coordinate(valueFraction(value, bounds), plotInsets.top, plotInsets.bottom)
      : undefined;
  const date = new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
  });
  const label =
    value !== undefined ? formatValue(value, unit) : (interval?.state ?? "No recorded state");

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
            className="absolute size-2 -translate-1/2 rounded-full border border-surface bg-accent"
            style={{ left: x, top: y }}
          />
        </>
      )}
      <div
        role="tooltip"
        className="history-preview absolute top-0 w-max max-w-full rounded-xl border border-divider bg-surface px-2.5 py-1.5 text-xs"
        style={{ left: `clamp(0px, calc(${x} - 76px), calc(100% - 152px))` }}
      >
        <time className="block text-muted tabular-nums" dateTime={new Date(time).toISOString()}>
          {date.format(time)}
        </time>
        <span className="block font-semibold tabular-nums">{label}</span>
      </div>
    </div>
  );
}
