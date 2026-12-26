import type { StateValue } from "./entity";
import labels from "./history.en.json";
import { oneOf } from "./record";

const hour = 60 * 60 * 1000;

export const historyRanges = {
  "1h": { label: labels["1h"], duration: hour },
  "24h": { label: labels["24h"], duration: 24 * hour },
  "3d": { label: labels["3d"], duration: 3 * 24 * hour },
  "7d": { label: labels["7d"], duration: 7 * 24 * hour },
  "30d": { label: labels["30d"], duration: 30 * 24 * hour },
} as const;

export type HistoryRange = keyof typeof historyRanges;
export const isHistoryRange = oneOf(Object.keys(historyRanges) as HistoryRange[]);
export const defaultHistoryRange: HistoryRange = "24h";

export interface HistorySample {
  time: number;
  /** Undefined while the entity had no usable value. */
  reading?: StateValue;
}

export type HistoryResult =
  | { status: "loading" }
  | { status: "ready"; samples: readonly HistorySample[]; end: number }
  | { status: "error" };

export function latestHistoryEnd(histories: readonly HistoryResult[]) {
  return histories.reduce(
    (latest, history) => (history.status === "ready" ? Math.max(latest, history.end) : latest),
    0,
  );
}
