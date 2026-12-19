import { useLayoutEffect, useMemo, useRef } from "react";
import { type BoundHistorySample, formatValue } from "../../binding/state";
import { useThemeMode } from "../../theme/mode";
import { ChartCursor } from "./ChartCursor";
import { drawLine } from "./line";
import {
  type ChartFrame,
  historyIntervals,
  numericBounds,
  plotInsets,
  plotLeft,
  position,
} from "./series";
import { drawTimeline } from "./timeline";

const renderers = {
  numeric: drawLine,
  categorical: drawTimeline,
};

function drawTimeScale(frame: ChartFrame) {
  const { context, colors, width, height, start, end, compact } = frame;
  const sameDay = new Date(start).toDateString() === new Date(end).toDateString();
  const timeOptions = { hour: "numeric", minute: "2-digit" } as const;
  const dayOptions = { month: "short", day: "numeric" } as const;
  const date = new Intl.DateTimeFormat(
    undefined,
    end - start <= 24 * 60 * 60 * 1000
      ? sameDay
        ? timeOptions
        : { ...dayOptions, ...timeOptions }
      : dayOptions,
  );
  const { left } = frame;
  const right = width - plotInsets.right;
  const bottom = height - plotInsets.bottom;
  const ticks = compact ? 2 : width < 430 ? 3 : 5;
  context.fillStyle = colors.muted;
  context.strokeStyle = colors.divider;
  context.lineWidth = 1;
  context.font = compact ? frame.fonts.micro : frame.fonts.caption;
  context.textBaseline = "bottom";
  context.beginPath();
  context.moveTo(left, bottom);
  context.lineTo(right, bottom);
  for (let index = 0; index < ticks; index += 1) {
    const time = start + ((end - start) * index) / (ticks - 1);
    const x = position(time, frame, left);
    context.moveTo(x, plotInsets.top);
    context.lineTo(x, bottom + 3);
    context.textAlign = index === 0 ? "left" : index === ticks - 1 ? "right" : "center";
    if (frame.timeLabels) context.fillText(date.format(time), x, height - 3);
  }
  context.stroke();
}

function draw(
  canvas: HTMLCanvasElement,
  input: Omit<ChartFrame, "context" | "width" | "height" | "colors" | "fonts">,
) {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (!width || !height) return;
  const context = canvas.getContext("2d");
  if (!context) return;
  const scale = window.devicePixelRatio || 1;
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  context.scale(scale, scale);
  const styles = getComputedStyle(canvas);
  const frame = {
    ...input,
    context,
    width,
    height,
    fonts: {
      micro: styles.getPropertyValue("--panel-chart-font-micro").trim(),
      caption: styles.getPropertyValue("--panel-chart-font-caption").trim(),
      small: styles.getPropertyValue("--panel-chart-font-small").trim(),
    },
    colors: {
      accent: styles.getPropertyValue("--panel-accent").trim(),
      divider: styles.getPropertyValue("--panel-divider").trim(),
      muted: styles.getPropertyValue("--panel-muted").trim(),
      inactive: styles.getPropertyValue("--panel-accent-soft").trim(),
    },
  };
  if (!frame.sparkline) drawTimeScale(frame);
  renderers[input.bounds ? "numeric" : "categorical"](frame);
}

export function HistoryChart({
  samples,
  start,
  end,
  unit,
  compact = false,
  sparkline = false,
  aligned = false,
  timeLabels = true,
  cursor,
  onCursor,
}: {
  samples: readonly BoundHistorySample[];
  start: number;
  end: number;
  unit?: string;
  compact?: boolean;
  sparkline?: boolean;
  aligned?: boolean;
  timeLabels?: boolean;
  cursor?: number;
  onCursor?: (cursor: number | undefined) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const themeMode = useThemeMode();
  const intervals = useMemo(() => historyIntervals(samples, start, end), [samples, start, end]);
  const bounds = useMemo(() => numericBounds(intervals), [intervals]);
  const left = sparkline ? 2 : plotLeft(Boolean(bounds) || aligned, compact);

  useLayoutEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const render = () =>
      draw(element, { intervals, start, end, unit, compact, bounds, left, timeLabels, sparkline });
    render();
    const resize = new ResizeObserver(render);
    resize.observe(element);
    return () => resize.disconnect();
  }, [intervals, start, end, unit, compact, bounds, left, timeLabels, sparkline, themeMode]);

  if (!intervals.length)
    return (
      <p className={sparkline ? "text-xs text-muted" : "px-1 py-4 text-sm text-muted"}>
        No history recorded for this range.
      </p>
    );
  const scale =
    bounds && `Minimum ${formatValue(bounds.min, unit)}, maximum ${formatValue(bounds.max, unit)}.`;
  const last = intervals.at(-1)?.reading;
  const recent = last && formatValue(last.value, last.kind === "numeric" ? unit : undefined);
  return (
    <div
      className="relative"
      onPointerMove={
        compact
          ? undefined
          : (event) => {
              const rect = event.currentTarget.getBoundingClientRect();
              const width = rect.width - left - plotInsets.right;
              if (width > 0)
                onCursor?.(Math.min(1, Math.max(0, (event.clientX - rect.left - left) / width)));
            }
      }
      onPointerLeave={compact ? undefined : () => onCursor?.(undefined)}
      onPointerCancel={compact ? undefined : () => onCursor?.(undefined)}
    >
      <canvas
        ref={canvas}
        role="img"
        aria-label={`History chart. Latest recorded state: ${recent}. ${scale ?? ""}`}
        className={`block w-full ${sparkline ? "h-10" : compact ? "h-24" : aligned ? "h-32 sm:h-36" : "h-52 sm:h-64"}`}
      />
      {!compact && cursor !== undefined && (
        <ChartCursor
          fraction={cursor}
          time={start + (end - start) * cursor}
          end={end}
          intervals={intervals}
          bounds={bounds}
          unit={unit}
          leftInset={left}
        />
      )}
    </div>
  );
}
