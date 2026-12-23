import { type Connection, getCollection } from "home-assistant-js-websocket";
import { useMemo, useSyncExternalStore } from "react";
import { type HistoryRange, type HistoryResult, historyRanges } from "../core/history";
import { type Logger, useLogger } from "../core/log";
import { isRecord } from "../core/record";
import { useConnection } from "./context";
import { bindHistory, type RecordedState } from "./entity";
import { errorMessage } from "./error";
import { useEntities } from "./home";

type RecordedHistory =
  | { status: "loading" }
  | { status: "ready"; samples: readonly RecordedState[]; end: number }
  | { status: "error" };

/**
 * The long-term statistics period whose mean a range draws, for entities that have statistics;
 * other entities and ranges draw recorded states.
 */
const statisticsPeriods: Partial<Record<HistoryRange, string>> = {
  "24h": "5minute",
  "3d": "hour",
  "7d": "hour",
  "30d": "hour",
};

function decodeSample(raw: unknown): RecordedState | undefined {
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
  const samples: RecordedState[] = [];
  for (const entry of raw) {
    const sample = decodeSample(entry);
    if (!sample) return undefined;
    samples.push(sample);
  }
  return { samples, start };
}

export function mergeHistory(
  existing: readonly RecordedState[],
  incoming: readonly RecordedState[],
  start: number,
): readonly RecordedState[] {
  const byTime = new Map(existing.map((sample) => [sample.time, sample]));
  for (const sample of incoming) byTime.set(sample.time, sample);
  const sorted = Array.from(byTime.values()).sort((a, b) => a.time - b.time);
  const first = sorted.findIndex((sample) => sample.time >= start);
  // Retain the last state before the window to draw its carried-in value.
  return first === -1 ? sorted.slice(-1) : sorted.slice(Math.max(0, first - 1));
}

/** Statistics rows become samples at each period's midpoint; undefined when a row is unusable. */
export function decodeStatistics(message: unknown, id: string): RecordedState[] | undefined {
  if (!isRecord(message)) return undefined;
  const rows = Object.hasOwn(message, id) ? message[id] : [];
  if (!Array.isArray(rows)) return undefined;
  const samples: RecordedState[] = [];
  for (const row of rows) {
    if (!isRecord(row) || typeof row.start !== "number" || typeof row.end !== "number")
      return undefined;
    if (typeof row.mean !== "number" || !Number.isFinite(row.mean)) continue;
    samples.push({ time: (row.start + row.end) / 2, state: row.mean });
  }
  return samples;
}

// Statistics are written every five minutes, so a statistics range refetches on that cadence.
const statisticsRefresh = 5 * 60 * 1000;

async function fetchStatistics(conn: Connection, id: string, range: HistoryRange) {
  const { duration } = historyRanges[range];
  const period = statisticsPeriods[range];
  if (!period) return undefined;
  const message = await conn.sendMessagePromise<unknown>({
    type: "recorder/statistics_during_period",
    start_time: new Date(Date.now() - duration).toISOString(),
    statistic_ids: [id],
    period,
    types: ["mean"],
  });
  return decodeStatistics(message, id);
}

/** Draws long ranges from HA's statistics means; returns undefined to use recorded states. */
async function subscribeStatistics(
  conn: Connection,
  store: { setState(state: RecordedHistory, overwrite: boolean): void },
  id: string,
  range: HistoryRange,
  logger: Logger,
) {
  const first = await fetchStatistics(conn, id, range).catch((error: unknown) => {
    logger.warning("Statistics unavailable; drawing recorded states", {
      entity: id,
      error: errorMessage(error),
    });
    return undefined;
  });
  if (!first?.length) return undefined;
  store.setState({ status: "ready", samples: first, end: Date.now() }, true);
  const timer = setInterval(async () => {
    const samples = await fetchStatistics(conn, id, range).catch((error: unknown) => {
      logger.warning("Statistics not refreshed; keeping the drawn ones until the next refresh", {
        entity: id,
        error: errorMessage(error),
      });
      return undefined;
    });
    if (samples?.length) store.setState({ status: "ready", samples, end: Date.now() }, true);
  }, statisticsRefresh);
  return () => clearInterval(timer);
}

export function historyCollection(
  connection: Connection,
  id: string,
  range: HistoryRange,
  logger: Logger,
) {
  const duration = historyRanges[range].duration;
  return getCollection<RecordedHistory>(
    connection,
    `_haPanel/history/${id}/${range}`,
    undefined,
    async (conn, store) => {
      const statistics = statisticsPeriods[range]
        ? await subscribeStatistics(conn, store, id, range, logger)
        : undefined;
      if (statistics) return statistics;
      const start = Date.now() - duration;
      const publish = (message: unknown) => {
        const decoded = decodeHistoryMessage(message, id);
        if (!decoded) {
          logger.warning("Unreadable history message", { entity: id });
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
      } catch (error) {
        logger.warning("History unavailable", { entity: id, error: errorMessage(error) });
        store.setState({ status: "error" }, true);
        return () => {};
      }
    },
  );
}

const loading: RecordedHistory = { status: "loading" };
const failed: RecordedHistory = { status: "error" };

function useRecordedHistories(ids: readonly string[], range: HistoryRange) {
  const connection = useConnection();
  const logger = useLogger();
  const selection = useMemo(() => {
    const collections = connection
      ? ids.map((id) => historyCollection(connection, id, range, logger))
      : [];
    const read = (index: number) => (connection ? (collections[index].state ?? loading) : failed);
    let snapshot = ids.map((_, index) => read(index));

    return {
      subscribe(notify: () => void) {
        const unsubscribe = collections.map((collection) => collection.subscribe(notify));
        return () =>
          unsubscribe.forEach((stop) => {
            stop();
          });
      },
      snapshot() {
        if (snapshot.some((entry, index) => entry !== read(index))) {
          snapshot = ids.map((_, index) => read(index));
        }
        return snapshot;
      },
    };
  }, [connection, ids, range, logger]);

  return useSyncExternalStore(selection.subscribe, selection.snapshot);
}

/** The samples of each entity over the range, in the order of ids, which must keep its identity. */
export function useHistorySeries(
  ids: readonly string[],
  range: HistoryRange,
): readonly HistoryResult[] {
  const histories = useRecordedHistories(ids, range);
  const entities = useEntities(ids);
  return useMemo(
    () =>
      histories.map((history, index) =>
        history.status === "ready"
          ? { ...history, samples: bindHistory(history.samples, entities[index]?.metadata) }
          : history,
      ),
    [histories, entities],
  );
}
