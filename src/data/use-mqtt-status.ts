import { useMemo, useSyncExternalStore } from "react";
import { mqttStatusCollection } from "./collections/mqtt-status";
import { useHassStore } from "./hass-hooks";

const empty = { publications: [], error: undefined };

export function useMqttStatus() {
  const store = useHassStore();
  const connection = useSyncExternalStore(store.subscribe, () => store.get()?.connection);
  const collection = useMemo(
    () => (connection ? mqttStatusCollection(connection) : undefined),
    [connection],
  );
  return useSyncExternalStore(
    (notify) => collection?.subscribe(notify) ?? (() => {}),
    () => collection?.state ?? empty,
  );
}
