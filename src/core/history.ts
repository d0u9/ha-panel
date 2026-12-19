const hour = 60 * 60 * 1000;

export const historyRanges = {
  "1h": { label: "1 hour", duration: hour },
  "24h": { label: "24 hours", duration: 24 * hour },
  "7d": { label: "7 days", duration: 7 * 24 * hour },
  "30d": { label: "30 days", duration: 30 * 24 * hour },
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
