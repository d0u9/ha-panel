import type { Connection } from "home-assistant-js-websocket";
import { useMemo } from "react";
import { registryCollection } from "./collections/registries";
import { createRegistryModel, type RegistryKind } from "./registry-model";
import { useCollection } from "./use-collection";

const empty: readonly never[] = [];

function useRegistry<K extends RegistryKind>(kind: K, enabled: boolean) {
  const open = useMemo(
    () => (enabled ? (connection: Connection) => registryCollection(connection, kind) : undefined),
    [enabled, kind],
  );
  return useCollection(open);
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
