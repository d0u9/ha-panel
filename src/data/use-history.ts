import { useMemo, useSyncExternalStore } from "react";
import type { HistoryRange, HistoryResult } from "../core/history";
import { useHassStore } from "../ha/hass-hooks";
import { historyCollection } from "./collections/history";

const loading: HistoryResult = { status: "loading" };
const error: HistoryResult = { status: "error" };

export function useHistorySeries(ids: readonly string[], range: HistoryRange) {
  const store = useHassStore();
  const connection = useSyncExternalStore(store.subscribe, () => store.get()?.connection);
  const selection = useMemo(() => {
    const collections = connection ? ids.map((id) => historyCollection(connection, id, range)) : [];
    const read = (index: number) => (connection ? (collections[index].state ?? loading) : error);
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
  }, [connection, ids, range]);

  return useSyncExternalStore(selection.subscribe, selection.snapshot);
}
