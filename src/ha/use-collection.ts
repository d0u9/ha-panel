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

/** One left a moment ago keeps its state for its next follower; a failure is worth another try. */
export function follow<T>(collection: Collection<CollectionResult<T>>, notify: () => void) {
  const cancel = collection.subscribe(notify);
  if (collection.state?.status === "error") void collection.refresh();
  return cancel;
}

/** Follow one collection. `open` must keep its identity; without it nothing is loaded. */
export function useCollection<T>(
  open?: (connection: Connection) => Collection<CollectionResult<T>>,
): CollectionResult<T> {
  const connection = useConnection();
  const selection = useMemo(() => {
    const collection = open && connection ? open(connection) : undefined;
    return {
      subscribe: (notify: () => void) => (collection ? follow(collection, notify) : () => {}),
      snapshot: () => collection?.state ?? (open && !connection ? disconnected : loading),
    };
  }, [connection, open]);
  return useSyncExternalStore(selection.subscribe, selection.snapshot);
}
