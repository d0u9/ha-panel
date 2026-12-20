import { useMemo, useSyncExternalStore } from "react";
import {
  entityPolicyStatusCollection,
  type PolicyStatus,
} from "./collections/entity-policy-status";
import { useHassStore } from "./hass-hooks";

const waiting: PolicyStatus = { failures: {} };

export function useEntityPolicyStatus() {
  const store = useHassStore();
  const connection = useSyncExternalStore(store.subscribe, () => store.get()?.connection);
  const collection = useMemo(
    () => (connection ? entityPolicyStatusCollection(connection) : undefined),
    [connection],
  );
  return useSyncExternalStore(
    (notify) => collection?.subscribe(notify) ?? (() => {}),
    () => collection?.state ?? waiting,
  );
}
