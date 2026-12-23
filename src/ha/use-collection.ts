import type { Collection, Connection } from "home-assistant-js-websocket";
import { useMemo, useSyncExternalStore } from "react";
import { notConnected } from "./channel";
import { useConnection } from "./context";
import type { CollectionResult } from "./list";

const loading = { status: "loading" } as const;
const disconnected = {
  status: "error",
  message: notConnected,
} as const;

/** Follow one collection. `open` must keep its identity; without it nothing is loaded. */
export function useCollection<T>(
  open?: (connection: Connection) => Collection<CollectionResult<T>>,
): CollectionResult<T> {
  const connection = useConnection();
  const selection = useMemo(() => {
    const collection = open && connection ? open(connection) : undefined;
    return {
      subscribe: (notify: () => void) => collection?.subscribe(notify) ?? (() => {}),
      snapshot: () => collection?.state ?? (open && !connection ? disconnected : loading),
    };
  }, [connection, open]);
  return useSyncExternalStore(selection.subscribe, selection.snapshot);
}
