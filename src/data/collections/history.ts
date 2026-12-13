import { type Connection, getCollection } from "home-assistant-js-websocket";
import {
  type HistoryRange,
  type HistoryResult,
  type HistorySample,
  historyRanges,
} from "../../core/history";

interface HistoryMessage {
  states: Record<string, { lu: number; s: string }[]>;
  start_time?: number;
}

export function mergeHistory(
  existing: readonly HistorySample[],
  incoming: readonly HistorySample[],
  start: number,
): readonly HistorySample[] {
  const byTime = new Map(existing.map((sample) => [sample.time, sample]));
  for (const sample of incoming) byTime.set(sample.time, sample);
  const sorted = Array.from(byTime.values()).sort((a, b) => a.time - b.time);
  const first = sorted.findIndex((sample) => sample.time >= start);
  // Retain the last state before the window to draw its carried-in value.
  return first === -1 ? sorted.slice(-1) : sorted.slice(Math.max(0, first - 1));
}

export function historyCollection(connection: Connection, id: string, range: HistoryRange) {
  const duration = historyRanges[range].duration;
  return getCollection<HistoryResult>(
    connection,
    `_haPanel/history/${id}/${range}`,
    undefined,
    async (conn, store) => {
      const start = Date.now() - duration;
      const publish = (message: HistoryMessage) => {
        const samples = (message.states[id] ?? []).map(({ lu, s }) => ({
          time: lu * 1000,
          state: s,
        }));
        const previous = store.state;
        // The initial payload uses the requested start on both first connect and resubscribe.
        const initial =
          message.start_time !== undefined && Math.abs(message.start_time * 1000 - start) < 1;
        const existing = !initial && previous?.status === "ready" ? previous.samples : [];
        const end = Date.now();
        store.setState(
          { status: "ready", samples: mergeHistory(existing, samples, end - duration), end },
          true,
        );
      };

      try {
        return await conn.subscribeMessage<HistoryMessage>(publish, {
          type: "history/stream",
          entity_ids: [id],
          start_time: new Date(start).toISOString(),
          include_start_time_state: true,
          minimal_response: true,
          no_attributes: true,
          significant_changes_only: false,
        });
      } catch {
        store.setState({ status: "error" }, true);
        return () => {};
      }
    },
  );
}
