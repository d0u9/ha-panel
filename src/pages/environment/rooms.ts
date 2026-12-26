import { useCallback } from "react";
import type { RegistryKind } from "../../core/registry";
import type { RegistryModel } from "../../data/registry-model";
import { useRegistries } from "../../data/use-registries";

export const roomRegistries: readonly RegistryKind[] = ["entities", "devices", "areas"];

/** Whether the views by room have a place for the entity. When the areas could not be read, nothing is left out. */
export function hasRoom(id: string, { model, error }: { model: RegistryModel; error: boolean }) {
  return error || model.area(id) !== undefined;
}

export function useHasRoom() {
  const registry = useRegistries(roomRegistries);
  return useCallback((id: string) => hasRoom(id, registry), [registry]);
}
