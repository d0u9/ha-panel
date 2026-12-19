import labels from "./en.json";

export const labelSizes = {
  small: labels.small,
  medium: labels.medium,
  large: labels.large,
} as const;

export type LabelSize = keyof typeof labelSizes;
export const defaultLabelSize: LabelSize = "small";

export function isLabelSize(value: string): value is LabelSize {
  return Object.hasOwn(labelSizes, value);
}
