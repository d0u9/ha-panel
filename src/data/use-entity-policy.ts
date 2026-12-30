import { useMemo } from "react";
import { usePanelData } from "../backend/panel-data";
import type { RegistryKind } from "../core/registry";
import {
  createEntityPolicy,
  type EntityRule,
  type EntityRules,
  entityPolicySource,
  updateRules,
} from "./entity-policy";
import { useDraft } from "./use-draft";
import { useRegistries } from "./use-registries";

const required: readonly RegistryKind[] = ["entities", "devices"];
const empty: EntityRules = {};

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
    registry: registry.model,
    ready,
    loading: registry.loading || source.data.status === "loading",
    error: registry.error || source.data.status === "error" || !!source.refreshError,
  };
}

/** The saved entity policy with an administrator's unsaved draft over it. */
export function useEntityPolicyEditor(saveFailed: string) {
  const source = useEntityPolicy();
  const { value, change, ...draft } = useDraft(
    entityPolicySource,
    source.data,
    source.reload,
    saveFailed,
  );
  const rules = value ?? empty;
  const { registry, ready } = source;
  const visible = useMemo(() => {
    const policy = createEntityPolicy(rules, registry);
    return (id: string) => ready && policy.visible(id);
  }, [rules, registry, ready]);
  return {
    ...draft,
    source,
    rules,
    visible,
    change: (names: readonly string[], update: (rule: EntityRule, name: string) => EntityRule) =>
      change((current) => updateRules(current, names, update)),
  };
}

export type EntityPolicyEditor = ReturnType<typeof useEntityPolicyEditor>;
