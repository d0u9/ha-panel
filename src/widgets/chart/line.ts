import { formatValue } from "../../binding/state";
import { type ChartFrame, plotInsets, position, valueFraction } from "./series";

function labelShares({ min, max }: { min: number; max: number }) {
  return min === max ? [0.5] : [0, 0.5, 1];
}

/** The value axis labels, top to bottom; the inset width and the drawing both read them. */
export function valueLabels(bounds: ChartFrame["bounds"], unit: string | undefined) {
  if (!bounds) return [];
  const { min, max } = bounds;
  return labelShares(bounds).map((share) => formatValue(max - (max - min) * share, unit));
}

export function drawLine(frame: ChartFrame) {
  const { context, colors, height, width, compact, unit, sparkline } = frame;
  const { bounds } = frame;
  if (!bounds) return;
  const bottom = height - (sparkline ? 3 : plotInsets.bottom);
  const top = sparkline ? 3 : plotInsets.top;
  const plotHeight = bottom - top;
  const { left } = frame;

  context.font = compact ? frame.fonts.micro : frame.fonts.caption;
  context.textBaseline = "middle";
  context.textAlign = "right";
  const labels = valueLabels(bounds, compact ? undefined : unit);
  for (const [index, share] of (sparkline ? [] : labelShares(bounds)).entries()) {
    const y = top + plotHeight * share;
    context.strokeStyle = colors.divider;
    context.lineWidth = 1;
    context.beginPath();
    context.moveTo(left, y);
    context.lineTo(width - plotInsets.right, y);
    context.stroke();
    context.fillStyle = colors.muted;
    context.fillText(labels[index], left - 6, y);
  }

  frame.series.forEach(({ intervals }, index) => {
    context.strokeStyle = colors.series[index % colors.series.length];
    context.setLineDash(index >= colors.series.length ? [4, 3] : []);
    context.lineWidth = compact ? 1.5 : 2;
    context.beginPath();
    // Numeric readings are measurements: consecutive samples join with straight lines, and
    // the last sample of a continuous run holds its value to the run's end.
    intervals.forEach((interval, i) => {
      if (interval.reading.kind !== "numeric") return;
      const y = top + valueFraction(interval.reading.value, bounds) * plotHeight;
      const x = position(interval.start, frame, left);
      if (intervals[i - 1]?.end === interval.start) context.lineTo(x, y);
      else context.moveTo(x, y);
      if (intervals[i + 1]?.start !== interval.end)
        context.lineTo(position(interval.end, frame, left), y);
    });
    context.stroke();
  });
  context.setLineDash([]);
}
