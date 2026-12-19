import { formatValue } from "../../binding/state";
import { type ChartFrame, plotInsets, position, valueFraction } from "./series";

export function drawLine(frame: ChartFrame) {
  const { context, colors, height, width, compact, unit, sparkline } = frame;
  const { bounds } = frame;
  if (!bounds) return;
  const { min, max } = bounds;
  const bottom = height - (sparkline ? 3 : plotInsets.bottom);
  const top = sparkline ? 3 : plotInsets.top;
  const plotHeight = bottom - top;
  const { left } = frame;

  context.font = compact ? frame.fonts.micro : frame.fonts.caption;
  context.textBaseline = "middle";
  context.textAlign = "right";
  for (const share of sparkline ? [] : min === max ? [0.5] : [0, 0.5, 1]) {
    const y = top + plotHeight * share;
    context.strokeStyle = colors.divider;
    context.lineWidth = 1;
    context.beginPath();
    context.moveTo(left, y);
    context.lineTo(width - plotInsets.right, y);
    context.stroke();
    context.fillStyle = colors.muted;
    context.fillText(
      formatValue(max - (max - min) * share, compact ? undefined : unit),
      left - 6,
      y,
    );
  }

  frame.series.forEach(({ intervals }, index) => {
    context.strokeStyle = colors.series[index % colors.series.length];
    context.setLineDash(index >= colors.series.length ? [4, 3] : []);
    context.lineWidth = compact ? 1.5 : 2;
    context.beginPath();
    let lastEnd: number | undefined;
    for (const interval of intervals) {
      if (interval.reading.kind !== "numeric") continue;
      const y = top + valueFraction(interval.reading.value, bounds) * plotHeight;
      const x = position(interval.start, frame, left);
      if (lastEnd === interval.start) context.lineTo(x, y);
      else context.moveTo(x, y);
      context.lineTo(position(interval.end, frame, left), y);
      lastEnd = interval.end;
    }
    context.stroke();
  });
  context.setLineDash([]);
}
