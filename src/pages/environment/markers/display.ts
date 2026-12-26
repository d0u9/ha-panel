import { oneOf } from "../../../core/record";
import labels from "./en.json";

export const labelSizes = {
  small: labels.small,
  medium: labels.medium,
  large: labels.large,
} as const;

export type LabelSize = keyof typeof labelSizes;
export const defaultLabelSize: LabelSize = "small";

export const isLabelSize = oneOf(Object.keys(labelSizes) as LabelSize[]);
