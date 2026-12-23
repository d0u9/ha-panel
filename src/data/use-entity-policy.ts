import { useMemo, useState } from "react";
import { usePanelData, usePanelFileAccess } from "../backend/panel-data";
import { messageOf } from "../core/error";
import type { RegistryKind } from "../core/registry";
import {
  createEntityPolicy,
  type EntityReference,
  type EntityRule,
  entityPolicyFile,
  entityPolicySource,
  updateRules,
} from "./entity-policy";
import { useRegistries } from "./use-registries";

const required: readonly RegistryKind[] = ["entities", "devices"];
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
    registry: registry.model,
    ready,
    loading: registry.loading || source.data.status === "loading",
    error: registry.error || source.data.status === "error" || !!source.refreshError,
  };
}

/** The saved entity policy with an administrator's unsaved draft over it. */
export function useEntityPolicyEditor(saveFailed: string) {
  const source = useEntityPolicy();
  const access = usePanelFileAccess();
  const [draft, setDraft] = useState<{ rules: EntityRule[]; version?: string }>();
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const data = source.data.status === "ready" ? source.data : undefined;
  const rules = draft?.rules ?? data?.value ?? [];
  const version = draft?.version ?? data?.versions?.[entityPolicyFile];
  const { registry, ready } = source;
  const visible = useMemo(() => {
    const policy = createEntityPolicy(rules, registry);
    return (id: string) => ready && policy.visible(id);
  }, [rules, registry, ready]);
  function change(refs: readonly EntityReference[], update: (rule: EntityRule) => EntityRule) {
    if (data) setDraft({ rules: updateRules(rules, refs, update), version });
  }
  async function save() {
    if (!draft?.version || !data || saving) return;
    setSaving(true);
    setError("");
    try {
      entityPolicySource.validate({ [entityPolicyFile]: draft.rules });
      await access.save(data.folder, entityPolicyFile, JSON.stringify(draft.rules), draft.version);
      await source.reload();
      setDraft(undefined);
    } catch (error) {
      setError(messageOf(error, saveFailed));
    } finally {
      setSaving(false);
    }
  }
  return {
    source,
    rules,
    visible,
    change,
    save,
    error,
    saving,
    dirty: !!draft,
    editable: !!data,
    canSave: !!version,
    discard: () => {
      setDraft(undefined);
      setError("");
    },
  };
}

export type EntityPolicyEditor = ReturnType<typeof useEntityPolicyEditor>;
