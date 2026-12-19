import { type Connection, getCollection } from "home-assistant-js-websocket";
import {
  type HistoryRange,
  type HistoryResult,
  type HistorySample,
  historyRanges,
} from "../../core/history";

import { isRecord } from "../record";

function decodeSample(raw: unknown): HistorySample | undefined {
  if (!isRecord(raw) || typeof raw.lu !== "number" || !Number.isFinite(raw.lu * 1000)) {
    return undefined;
  }
  const state = raw.s;
  if (typeof state !== "string" && !(typeof state === "number" && Number.isFinite(state))) {
    return undefined;
  }
  return { time: raw.lu * 1000, state };
}

export function decodeHistoryMessage(message: unknown, id: string) {
  if (!isRecord(message) || !isRecord(message.states)) return undefined;
  // An in-memory host can supply a native date; JSON transport uses epoch seconds.
  const timestamp = message.start_time;
  const start = timestamp instanceof Date ? timestamp.getTime() / 1000 : timestamp;
  if (start !== undefined && (typeof start !== "number" || !Number.isFinite(start))) {
    return undefined;
  }
  const raw = Object.hasOwn(message.states, id) ? message.states[id] : [];
  if (!Array.isArray(raw)) return undefined;
  const samples: HistorySample[] = [];
  for (const entry of raw) {
    const sample = decodeSample(entry);
    if (!sample) return undefined;
    samples.push(sample);
  }
  return { samples, start };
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
      const publish = (message: unknown) => {
        const decoded = decodeHistoryMessage(message, id);
        if (!decoded) {
          store.setState({ status: "error" }, true);
          return;
        }
        const previous = store.state;
        // The initial payload uses the requested start on both first connect and resubscribe.
        const initial = decoded.start !== undefined && Math.abs(decoded.start * 1000 - start) < 1;
        const existing = !initial && previous?.status === "ready" ? previous.samples : [];
        const end = Date.now();
        store.setState(
          {
            status: "ready",
            samples: mergeHistory(existing, decoded.samples, end - duration),
            end,
          },
          true,
        );
      };

      try {
        return await conn.subscribeMessage<unknown>(publish, {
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
