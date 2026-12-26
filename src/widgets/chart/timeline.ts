import { formatValue } from "../../binding/state";
import { isOn } from "../../core/entity";
import { type ChartFrame, plotInsets, position } from "./series";

export function drawTimeline(frame: ChartFrame) {
  const { context, colors, height, compact, sparkline } = frame;
  const band = sparkline ? 12 : compact ? 19 : 30;
  const top = (height - (sparkline ? 0 : plotInsets.bottom) - band) / 2;
  context.font = compact ? frame.fonts.micro : frame.fonts.small;
  context.textAlign = "center";
  context.textBaseline = "middle";

  const inset = frame.left;
  const categories = new Map<string | number | boolean, number>();
  for (const interval of frame.series[0].intervals) {
    const left = position(interval.start, frame, inset);
    const width = position(interval.end, frame, inset) - left;
    const { reading } = interval;
    if (!categories.has(reading.value)) categories.set(reading.value, categories.size);
    const active = isOn(reading) ?? (categories.get(reading.value) ?? 0) % 2 === 0;
    const label = formatValue(reading.value, reading.kind === "numeric" ? frame.unit : undefined);
    context.fillStyle = active ? colors.accent : colors.inactive;
    context.fillRect(left, top, width, band);
    context.fillStyle = colors.divider;
    context.fillRect(left, top, 1, band);
    if (sparkline || width < context.measureText(label).width + 12) continue;
    context.fillStyle = active ? colors.inactive : colors.muted;
    context.fillText(label, left + width / 2, top + band / 2);
  }
}
