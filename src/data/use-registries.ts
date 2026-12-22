import { useMemo } from "react";
import type { RegistryKind } from "../core/registry";
import { useRegistryEntries } from "../ha/registries";
import { createRegistryModel } from "./registry-model";

const empty: readonly never[] = [];

export function useRegistries(required: readonly RegistryKind[]) {
  const entities = useRegistryEntries("entities", required.includes("entities"));
  const devices = useRegistryEntries("devices", required.includes("devices"));
  const areas = useRegistryEntries("areas", required.includes("areas"));
  const floors = useRegistryEntries("floors", required.includes("floors"));
  const labels = useRegistryEntries("labels", required.includes("labels"));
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
