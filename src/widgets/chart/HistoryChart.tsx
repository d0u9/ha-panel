import { type PointerEvent, useLayoutEffect, useMemo, useRef } from "react";
import { formatValue } from "../../binding/state";
import { ErrorBoundary } from "../../core/ErrorBoundary";
import { messageOf } from "../../core/error";
import { historyRanges } from "../../core/history";
import { fill } from "../../core/text";
import { useThemeMode } from "../../theme/mode";
import { ChartCursor } from "./ChartCursor";
import labels from "./en.json";
import { drawLine, valueLabels } from "./line";
import {
  type ChartFrame,
  type HistorySeries,
  type PlotSeries,
  plotGroups,
  plotInsets,
  plotLeft,
  position,
  prepareSeries,
  type seriesBounds,
  seriesDash,
  timeTicks,
} from "./series";
import { drawTimeline } from "./timeline";

const seriesColors = [
  "accent",
  "chart-series-2",
  "chart-series-3",
  "chart-series-4",
  "chart-series-5",
  "chart-series-6",
] as const;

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
    end - start <= historyRanges["24h"].duration
      ? sameDay
        ? timeOptions
        : { ...dayOptions, ...timeOptions }
      : dayOptions,
  );
  const { left } = frame;
  const right = width - plotInsets.right;
  const bottom = height - plotInsets.bottom;
  context.fillStyle = colors.muted;
  context.strokeStyle = colors.divider;
  context.lineWidth = 1;
  context.font = compact ? frame.fonts.micro : frame.fonts.caption;
  const label = Math.max(
    ...[start, end].map((time) => context.measureText(date.format(time)).width),
  );
  const ticks = compact ? 2 : timeTicks(right - left, label);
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

type Drawing = Omit<ChartFrame, "context" | "width" | "height" | "colors" | "fonts">;

function draw(canvas: HTMLCanvasElement, input: Drawing) {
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
      series: seriesColors.map((role) => styles.getPropertyValue(`--panel-${role}`).trim()),
    },
  };
  if (!frame.sparkline) drawTimeScale(frame);
  renderers[input.bounds ? "numeric" : "categorical"](frame);
}

interface ChartOptions {
  start: number;
  end: number;
  unit?: string;
  compact?: boolean;
  sparkline?: boolean;
  aligned?: boolean;
  timeLabels?: boolean;
  cursor?: number;
  onCursor?: (cursor: number | undefined) => void;
}

type ChartProps = ChartOptions & { series: readonly HistorySeries[] };

export function HistoryChart(props: ChartProps) {
  return (
    <ErrorBoundary
      fallback={(error) => (
        <p role="alert" className="text-sm">
          {fill(labels.failed, { error: messageOf(error) })}
        </p>
      )}
    >
      <ChartGroups {...props} />
    </ErrorBoundary>
  );
}

function ChartGroups({ series, ...options }: ChartProps) {
  const prepared = useMemo(
    () => prepareSeries(series, options.start, options.end),
    [series, options.start, options.end],
  );
  const groups = useMemo(() => plotGroups(prepared), [prepared]);
  return (
    <div className={groups.length > 1 ? "grid gap-2" : undefined}>
      {groups.map(({ series, bounds }) => (
        <section
          key={series[0].id}
          aria-label={
            series
              .map(({ name }) => name)
              .filter(Boolean)
              .join(", ") || undefined
          }
        >
          <ChartPlot
            {...options}
            aligned={options.aligned || groups.length > 1}
            series={series}
            bounds={bounds}
          />
          <ChartLegend series={series} />
        </section>
      ))}
    </div>
  );
}

function ChartLegend({ series }: { series: readonly PlotSeries[] }) {
  if (series.length === 1)
    return series[0].name ? <p className="text-xs text-muted">{series[0].name}</p> : null;
  return (
    <ul className="chart-legend">
      {series.map(({ id, name, intervals }, index) => (
        <li key={id}>
          <svg className="chart-legend__line" viewBox="0 0 28 2" aria-hidden="true">
            <line
              x2="28"
              y1="1"
              y2="1"
              stroke={`var(--panel-${seriesColors[index % seriesColors.length]})`}
              strokeWidth="2"
              strokeDasharray={seriesDash(index).join(" ")}
            />
          </svg>
          <span>{name}</span>
          {!intervals.length && <span className="text-muted">({labels.noHistory})</span>}
        </li>
      ))}
    </ul>
  );
}

function chartLeft({
  sparkline,
  bounds,
  aligned,
  compact,
  unit,
}: {
  sparkline: boolean;
  bounds: ReturnType<typeof seriesBounds>;
  aligned: boolean;
  compact: boolean;
  unit?: string;
}) {
  if (sparkline) return 2;
  const labels = valueLabels(bounds, compact ? undefined : unit);
  return plotLeft(Boolean(bounds) || aligned, compact, labels);
}

/** A canvas that shows the plot, drawn again when an input, its size or the theme changes. */
function useDrawing({
  series,
  start,
  end,
  unit,
  compact,
  bounds,
  left,
  timeLabels,
  sparkline,
}: Drawing) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const themeMode = useThemeMode();
  useLayoutEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const render = () =>
      draw(element, { series, start, end, unit, compact, bounds, left, timeLabels, sparkline });
    render();
    const resize = new ResizeObserver(render);
    resize.observe(element);
    return () => resize.disconnect();
  }, [series, start, end, unit, compact, bounds, left, timeLabels, sparkline, themeMode]);
  return canvas;
}

/** The plot in words: the latest reading of each series and the scale. */
function describe(
  series: readonly PlotSeries[],
  bounds: ReturnType<typeof seriesBounds>,
  unit?: string,
) {
  const scale =
    bounds &&
    `${labels.minimum} ${formatValue(bounds.min, unit)}, ${labels.maximum} ${formatValue(bounds.max, unit)}.`;
  const recent = series
    .map(({ name, intervals }) => {
      const last = intervals.at(-1)?.reading;
      return `${name ? `${name}: ` : ""}${last ? formatValue(last.value, last.kind === "numeric" ? unit : undefined) : labels.noHistory}`;
    })
    .join("; ");
  return `${labels.latestRecordedState} ${recent}. ${scale ?? ""}`;
}

/** Where the pointer is across the plot, from 0 to 1; undefined while the plot has no width. */
function pointerShare(event: PointerEvent<HTMLElement>, left: number) {
  const rect = event.currentTarget.getBoundingClientRect();
  const width = rect.width - left - plotInsets.right;
  return width > 0
    ? Math.min(1, Math.max(0, (event.clientX - rect.left - left) / width))
    : undefined;
}

function cursorHandlers(left: number, onCursor: ChartOptions["onCursor"]) {
  const clear = () => onCursor?.(undefined);
  return {
    onPointerMove: (event: PointerEvent<HTMLElement>) => {
      const share = pointerShare(event, left);
      if (share !== undefined) onCursor?.(share);
    },
    onPointerLeave: clear,
    onPointerCancel: clear,
  };
}

function ChartPlot({
  series,
  bounds,
  start,
  end,
  unit,
  compact = false,
  sparkline = false,
  aligned = false,
  timeLabels = true,
  cursor,
  onCursor,
}: ChartOptions & { series: readonly PlotSeries[]; bounds: ReturnType<typeof seriesBounds> }) {
  const left = chartLeft({ sparkline, bounds, aligned, compact, unit });
  const canvas = useDrawing({
    series,
    start,
    end,
    unit,
    compact,
    bounds,
    left,
    timeLabels,
    sparkline,
  });

  if (!series.some(({ intervals }) => intervals.length))
    return (
      <p className={sparkline ? "text-xs text-muted" : "px-1 py-4 text-sm text-muted"}>
        {labels.noHistoryForRange}
      </p>
    );
  return (
    <div className="relative" {...(!compact && cursorHandlers(left, onCursor))}>
      <canvas
        ref={canvas}
        role="img"
        aria-label={describe(series, bounds, unit)}
        className={`block w-full ${sparkline ? "h-10" : compact ? "h-24" : aligned ? "h-32 sm:h-36" : "h-52 sm:h-64"}`}
      />
      {!compact && cursor !== undefined && (
        <ChartCursor
          fraction={cursor}
          time={start + (end - start) * cursor}
          end={end}
          series={series}
          bounds={bounds}
          unit={unit}
          leftInset={left}
        />
      )}
    </div>
  );
}
