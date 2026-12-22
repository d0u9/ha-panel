import type { Collection, Connection } from "home-assistant-js-websocket";
import { useMemo, useSyncExternalStore } from "react";
import type { CollectionResult } from "./collections/list";
import { useHassStore } from "./hass-hooks";

const loading = { status: "loading" } as const;
export const disconnected = {
  status: "error",
  message: "Home Assistant is not connected.",
} as const;

/** Follow one collection. `open` must keep its identity; without it nothing is loaded. */
export function useCollection<T>(
  open?: (connection: Connection) => Collection<CollectionResult<T>>,
): CollectionResult<T> {
  const store = useHassStore();
  const connection = useSyncExternalStore(store.subscribe, () => store.get()?.connection);
  const selection = useMemo(() => {
    const collection = open && connection ? open(connection) : undefined;
    return {
      subscribe: (notify: () => void) => collection?.subscribe(notify) ?? (() => {}),
      snapshot: () => collection?.state ?? (open && !connection ? disconnected : loading),
    };
  }, [connection, open]);
  return useSyncExternalStore(selection.subscribe, selection.snapshot);
}
