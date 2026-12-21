import { useMemo, useSyncExternalStore } from "react";
import { registryCollection } from "./collections/registries";
import { useHassStore } from "./hass-hooks";
import { createRegistryModel, type RegistryKind } from "./registry-model";

const loading = { status: "loading" } as const;
const error = { status: "error" } as const;
const empty: readonly never[] = [];

function useRegistry<K extends RegistryKind>(kind: K, enabled: boolean) {
  const store = useHassStore();
  const connection = useSyncExternalStore(store.subscribe, () => store.get()?.connection);
  const collection = useMemo(
    () => (enabled && connection ? registryCollection(connection, kind) : undefined),
    [connection, enabled, kind],
  );
  const selection = useMemo(
    () => ({
      subscribe: (notify: () => void) => collection?.subscribe(notify) ?? (() => {}),
      snapshot: () => collection?.state ?? (enabled && !connection ? error : loading),
    }),
    [collection, connection, enabled],
  );
  return useSyncExternalStore(selection.subscribe, selection.snapshot);
}

export function useRegistries(required: readonly RegistryKind[]) {
  const entities = useRegistry("entities", required.includes("entities"));
  const devices = useRegistry("devices", required.includes("devices"));
  const areas = useRegistry("areas", required.includes("areas"));
  const floors = useRegistry("floors", required.includes("floors"));
  const labels = useRegistry("labels", required.includes("labels"));
  return useMemo(() => {
    const results = { entities, devices, areas, floors, labels };
    return {
      model: createRegistryModel({
        entities: entities.status === "ready" ? entities.entries : empty,
        devices: devices.status === "ready" ? devices.entries : empty,
        areas: areas.status === "ready" ? areas.entries : empty,
        floors: floors.status === "ready" ? floors.entries : empty,
        labels: labels.status === "ready" ? labels.entries : empty,
      }),
      loading: required.some((key) => results[key].status === "loading"),
      error: required.some((key) => results[key].status === "error"),
    };
  }, [entities, devices, areas, floors, labels, required]);
}
