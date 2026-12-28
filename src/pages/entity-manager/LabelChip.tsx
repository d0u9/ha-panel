import type { CSSProperties } from "react";

/** A label by its name, marked with the color it has in Home Assistant, if any. */
export function LabelChip({ name, color }: { name: string; color?: string }) {
  return (
    <span
      className="label-chip"
      data-color={color && ""}
      style={color ? ({ "--label-color": color } as CSSProperties) : undefined}
    >
      {name}
    </span>
  );
}
