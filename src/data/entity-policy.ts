import { entityDomain, isEntityId } from "../core/entity";
import { isRecord, isTexts } from "../core/record";
import type { DataSource } from "../core/subpage";
import type { RegistryModel } from "./registry-model";

export interface EntitySettings {
  name?: string | null;
  icon?: string | null;
  area_id?: string | null;
  labels?: string[];
  hidden_by?: "user" | null;
  disabled_by?: "user" | null;
  new_entity_id?: string;
}

/** What is declared of an entity: its settings in the home, and whether the panel hides it. */
export type EntityRule = EntitySettings & { hidden?: true };

/** The section's document: each entity by its name, see entityName. */
export type EntityRules = Readonly<Record<string, EntityRule>>;

export const entityPolicyFile = "entities.json";
export const entityPolicySection = "entities";

/** The name of an entity: domain, platform and unique ID, or its entity ID when it has no unique ID. */
export function entityName(id: string, registry: RegistryModel) {
  const platform = registry.entity(id)?.platform;
  const uniqueId = registry.uniqueId(id);
  return platform && uniqueId ? [entityDomain(id), platform, uniqueId].join("/") : id;
}

/** The parts of a name; a unique ID may hold a slash, an entity ID has none. */
function parts(name: string) {
  const [domain, platform, ...rest] = name.split("/");
  return { domain, platform, uniqueId: rest.join("/") };
}

/** Whether settings can be declared of an entity with this name: the home finds it by its unique ID only. */
export const hasUniqueId = (name: string) => name.includes("/");

/** The domain of the entity with this name. */
export const domainOf = (name: string) => (hasUniqueId(name) ? parts(name).domain : undefined);

function validName(name: string) {
  return hasUniqueId(name) ? Object.values(parts(name)).every(Boolean) : isEntityId(name);
}

function validRule(name: string, rule: unknown): rule is EntityRule {
  if (!isRecord(rule)) return false;
  return Object.entries(rule).every(([key, field]) => {
    if (key === "hidden") return field === undefined || field === true;
    if (!hasUniqueId(name)) return false;
    switch (key) {
      case "name":
      case "icon":
      case "area_id":
        return field === null || typeof field === "string";
      case "hidden_by":
      case "disabled_by":
        return field === null || field === "user";
      case "new_entity_id":
        return isEntityId(field) && entityDomain(field) === domainOf(name);
      case "labels":
        return isTexts(field) && field.every((label) => label.length > 0);
      default:
        return false;
    }
  });
}

export const entityPolicySource: DataSource<EntityRules> = {
  id: entityPolicySection,
  dataFiles: [entityPolicyFile],
  validate(files) {
    const rules = files[entityPolicyFile];
    if (
      !isRecord(rules) ||
      !Object.entries(rules).every(([name, rule]) => validName(name) && validRule(name, rule))
    )
      throw new Error("Invalid entity policy.");
    return rules as EntityRules;
  },
};

/** The settings of a rule, without what only the panel uses. */
export function settingsOf(rule: EntityRule | undefined): EntitySettings | undefined {
  if (!rule) return undefined;
  const { hidden: _, ...settings } = rule;
  return Object.keys(settings).length ? settings : undefined;
}

export function createEntityPolicy(rules: EntityRules, registry: RegistryModel) {
  const rule = (id: string) => {
    const name = entityName(id, registry);
    return Object.hasOwn(rules, name) ? rules[name] : undefined;
  };
  return { rule, visible: (id: string) => !rule(id)?.hidden };
}

/** Change the rules of these entities; one that declares nothing is removed. */
export function updateRules(
  rules: EntityRules,
  names: readonly string[],
  change: (rule: EntityRule, name: string) => EntityRule,
): EntityRules {
  const next = new Map(Object.entries(rules));
  for (const name of names) {
    const { hidden, ...settings } = change(next.get(name) ?? {}, name);
    const rule: EntityRule = hidden ? { hidden, ...settings } : settings;
    if (Object.keys(rule).length) next.set(name, rule);
    else next.delete(name);
  }
  return Object.fromEntries(next);
}
