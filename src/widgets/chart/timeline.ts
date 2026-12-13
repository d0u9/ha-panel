import { type ChartFrame, plotInsets, position } from "./series";

export function drawTimeline(frame: ChartFrame) {
  const { context, colors, intervals, height, compact, sparkline } = frame;
  const band = sparkline ? 12 : compact ? 19 : 30;
  const top = (height - (sparkline ? 0 : plotInsets.bottom) - band) / 2;
  context.font = compact ? "10px system-ui" : "12px system-ui";
  context.textAlign = "center";
  context.textBaseline = "middle";

  const inset = frame.left;
  for (const interval of intervals) {
    const left = position(interval.start, frame, inset);
    const width = position(interval.end, frame, inset) - left;
    context.fillStyle = interval.state === "off" ? colors.inactive : colors.accent;
    context.fillRect(left, top, width, band);
    if (sparkline || width < context.measureText(interval.state).width + 12) continue;
    context.fillStyle = interval.state === "off" ? colors.muted : colors.inactive;
    context.fillText(interval.state, left + width / 2, top + band / 2);
  }
}
