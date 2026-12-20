import { useMemo } from "react";
import { createEntityPolicy, entityPolicySource } from "./entity-policy";
import { usePanelData } from "./panel-data";
import type { RegistryKind } from "./registry-model";
import { useRegistries } from "./use-registries";

const required: readonly RegistryKind[] = ["entities"];
const empty = [] as const;

export function useEntityPolicy() {
  const registry = useRegistries(required);
  const source = usePanelData(entityPolicySource);
  const rules = source.data.status === "ready" ? source.data.value : empty;
  const ready = !registry.loading && !registry.error && source.data.status === "ready";
  const policy = useMemo(() => {
    const resolved = createEntityPolicy(rules, registry.model);
    return { ...resolved, visible: (id: string) => ready && resolved.visible(id) };
  }, [rules, registry.model, ready]);
  return {
    ...source,
    policy,
    loading: registry.loading || source.data.status === "loading",
    error: registry.error || source.data.status === "error" || !!source.refreshError,
  };
}
