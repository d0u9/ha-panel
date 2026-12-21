import { useMemo, useSyncExternalStore } from "react";
import {
  distributionCatalog,
  distributionPublication,
  validateDistribution,
} from "./collections/distribution";
import type { NativeDistribution } from "./distribution";
import { useHassStore } from "./hass-hooks";

const loading = { status: "loading" } as const;
const disconnected = { status: "error", message: "Home Assistant is not connected." } as const;

export function useDistribution() {
  const store = useHassStore();
  const connection = useSyncExternalStore(store.subscribe, () => store.get()?.connection);
  const collection = useMemo(
    () => (connection ? distributionCatalog(connection) : undefined),
    [connection],
  );
  const data = useSyncExternalStore(
    (notify) => collection?.subscribe(notify) ?? (() => {}),
    () => collection?.state ?? (connection ? loading : disconnected),
  );
  const publicationCollection = useMemo(
    () => (connection ? distributionPublication(connection) : undefined),
    [connection],
  );
  const publication = useSyncExternalStore(
    (notify) => publicationCollection?.subscribe(notify) ?? (() => {}),
    () => publicationCollection?.state ?? (connection ? loading : disconnected),
  );
  return {
    data,
    publication,
    refresh() {
      void collection?.refresh();
      void publicationCollection?.refresh();
    },
    validate(block: NativeDistribution) {
      if (!connection) throw new Error(disconnected.message);
      return validateDistribution(connection, block);
    },
  };
}
