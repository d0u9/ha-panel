import labels from "./history.en.json";

const hour = 60 * 60 * 1000;

// statistics names the HA long-term statistics period whose mean a range draws, for entities
// that have statistics; other entities and the 1h range draw recorded states.
export const historyRanges = {
  "1h": { label: labels["1h"], duration: hour },
  "24h": { label: labels["24h"], duration: 24 * hour, statistics: "5minute" },
  "3d": { label: labels["3d"], duration: 3 * 24 * hour, statistics: "hour" },
  "7d": { label: labels["7d"], duration: 7 * 24 * hour, statistics: "hour" },
  "30d": { label: labels["30d"], duration: 30 * 24 * hour, statistics: "hour" },
} as const;

export type HistoryRange = keyof typeof historyRanges;

export interface HistorySample {
  time: number;
  state: string | number;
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
