import type { DataSource } from "../core/subpage";
import { type MqttExportRule, validMqttRule } from "./mqtt-export";
import { isRecord } from "./record";
import type { RegistryModel } from "./registry-model";

export type EntityReference =
  | { domain: string; platform: string; uniqueId: string; entityId?: never }
  | { entityId: string; domain?: never; platform?: never; uniqueId?: never };

export interface EntitySettings {
  name?: string | null;
  icon?: string | null;
  area_id?: string | null;
  labels?: string[];
  hidden_by?: "user" | null;
  disabled_by?: "user" | null;
  new_entity_id?: string;
}

export interface EntityRule {
  ref: EntityReference;
  hidden?: true;
  settings?: EntitySettings;
  mqtt?: MqttExportRule;
}

export const entityPolicyFile = "entity-policy.json";
export const entityPolicySection = "entity-manager";

export function referenceFor(id: string, registry: RegistryModel): EntityReference {
  const entry = registry.entity(id);
  return entry?.platform && entry.uniqueId
    ? { domain: id.split(".", 1)[0], platform: entry.platform, uniqueId: entry.uniqueId }
    : { entityId: id };
}

export function referenceKey(ref: EntityReference) {
  return ref.entityId !== undefined
    ? JSON.stringify([ref.entityId])
    : JSON.stringify([ref.domain, ref.platform, ref.uniqueId]);
}

export function validReference(value: unknown): value is EntityReference {
  if (!isRecord(value)) return false;
  const keys = Object.keys(value);
  return (
    (keys.length === 1 &&
      typeof value.entityId === "string" &&
      /^[a-z0-9_]+\.[a-z0-9_]+$/.test(value.entityId)) ||
    (keys.length === 3 &&
      [value.domain, value.platform, value.uniqueId].every(
        (part) => typeof part === "string" && part.length > 0,
      ))
  );
}

function validSettings(value: unknown, ref: EntityReference): boolean {
  if (value === undefined) return true;
  if (!isRecord(value) || (ref.entityId !== undefined && Object.keys(value).length > 0))
    return false;
  return Object.entries(value).every(([key, field]) => {
    switch (key) {
      case "name":
      case "icon":
      case "area_id":
        return field === null || typeof field === "string";
      case "hidden_by":
      case "disabled_by":
        return field === null || field === "user";
      case "new_entity_id":
        return (
          typeof field === "string" &&
          /^[a-z0-9_]+\.[a-z0-9_]+$/.test(field) &&
          field.split(".", 1)[0] === ref.domain
        );
      case "labels":
        return (
          Array.isArray(field) &&
          field.every((label) => typeof label === "string" && label.length > 0)
        );
      default:
        return false;
    }
  });
}

function validRule(rule: unknown): rule is EntityRule {
  return (
    isRecord(rule) &&
    Object.keys(rule).every((key) => ["ref", "hidden", "settings", "mqtt"].includes(key)) &&
    validReference(rule.ref) &&
    (rule.hidden === undefined || rule.hidden === true) &&
    validSettings(rule.settings, rule.ref) &&
    (rule.mqtt === undefined || validMqttRule(rule.mqtt))
  );
}

export const entityPolicySource: DataSource<EntityRule[]> = {
  id: entityPolicySection,
  dataFiles: [entityPolicyFile],
  validate(files) {
    const rules = files[entityPolicyFile];
    if (
      !Array.isArray(rules) ||
      !rules.every(validRule) ||
      new Set(rules.map((rule) => referenceKey(rule.ref))).size !== rules.length
    ) {
      throw new Error("Invalid entity policy.");
    }
    const topics = rules.flatMap((rule) => (rule.mqtt?.enabled ? [rule.mqtt.topic] : []));
    if (new Set(topics).size !== topics.length) throw new Error("MQTT topics must be unique.");
    return rules;
  },
};

function indexRules(rules: readonly EntityRule[]) {
  return new Map(rules.map((rule) => [referenceKey(rule.ref), rule]));
}

export function createEntityPolicy(rules: readonly EntityRule[], registry: RegistryModel) {
  const byReference = indexRules(rules);
  return {
    rule(id: string) {
      return byReference.get(referenceKey(referenceFor(id, registry)));
    },
    visible(id: string) {
      return !byReference.get(referenceKey(referenceFor(id, registry)))?.hidden;
    },
  };
}

export function updateRules(
  rules: readonly EntityRule[],
  refs: readonly EntityReference[],
  change: (rule: EntityRule) => EntityRule,
) {
  const byReference = indexRules(rules);
  for (const ref of refs) {
    const key = referenceKey(ref);
    const next = change(byReference.get(key) ?? { ref });
    if (next.hidden || next.mqtt || Object.keys(next.settings ?? {}).length)
      byReference.set(key, next);
    else byReference.delete(key);
  }
  return Array.from(byReference.values());
}
