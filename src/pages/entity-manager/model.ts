import { displayText, type EntityFormatter } from "../../binding/state";
import { type Entities, entityDomain } from "../../core/entity";
import {
  type EntityRules,
  type EntitySettings,
  entityName,
  hasUniqueId,
} from "../../data/entity-policy";
import type { RegistryModel } from "../../data/registry-model";
import text from "./en.json";

/** The area with the draft over it, where null leaves the entity the area of its device. */
function areaName(id: string, authored: string | null | undefined, registry: RegistryModel) {
  if (authored) return registry.areaName(authored);
  return (authored === null ? registry.inheritedArea(id) : registry.area(id))?.name;
}

export function entityRows(
  entities: Entities,
  registry: RegistryModel,
  format?: EntityFormatter,
  settings: (id: string) => EntitySettings | undefined = () => undefined,
) {
  return Array.from(new Set([...registry.entityIds(), ...Object.keys(entities)]), (id) => {
    const entry = registry.entity(id);
    const live = entities[id];
    const key = entityName(id, registry);
    const authored = settings(id);
    const labelIds = authored?.labels ?? entry?.labels ?? [];
    const ownLabels = registry.labels(labelIds);
    const tags = ownLabels.map((label) => label.name);
    const availability = !live
      ? text.missing
      : live.unavailable
        ? text.unavailable
        : text.available;
    return {
      id,
      entry,
      /** Its name in the entity policy. */
      key,
      /** Whether settings, labels included, can be declared of it. */
      settable: !!entry && hasUniqueId(key),
      deviceId: entry?.deviceId,
      labelIds,
      ownLabels,
      name: entry?.name ?? live?.name ?? entry?.originalName ?? id,
      integration: entry?.platform ?? text.unregistered,
      device: registry.device(id)?.name ?? text.none,
      area: areaName(id, authored?.area_id, registry) ?? text.none,
      floor: registry.floor(id)?.name ?? text.none,
      category: entry?.entityCategory ?? text.none,
      type: entityDomain(id),
      labels: tags.join(", ") || text.none,
      tags,
      availability,
      status: [entry?.disabledBy && text.disabled, entry?.hiddenBy && text.hidden, availability]
        .filter(Boolean)
        .join(", "),
      state: live?.text ?? text.none,
      display: live ? displayText(live, format) : text.none,
      details: live?.details,
    };
  });
}

export type EntityRow = ReturnType<typeof entityRows>[number];
export const fields = [
  "name",
  "integration",
  "device",
  "area",
  "floor",
  "type",
  "category",
  "labels",
  "status",
] as const;
export type Field = (typeof fields)[number];

export function facetValues(row: EntityRow, field: Field): readonly string[] {
  if (field === "labels") return row.tags.length ? row.tags : [text.none];
  if (field === "status")
    return [
      row.availability,
      ...(row.entry?.disabledBy ? [text.disabled] : []),
      ...(row.entry?.hiddenBy ? [text.hidden] : []),
    ];
  return [row[field]];
}

/** The names of the declared entities that the home does not have. */
export function unresolvedRules(rules: EntityRules, rows: readonly EntityRow[]) {
  const current = new Set(rows.map((row) => row.key));
  return Object.keys(rules).filter((name) => !current.has(name));
}

const inOrder = (value: unknown) =>
  JSON.stringify(Array.isArray(value) ? [...value].sort() : value);

/** The names of the declared settings that the home has otherwise. */
export function differing<T extends object>(declared: T, current: T) {
  return (Object.keys(declared) as (keyof T & string)[]).filter(
    (key) => inOrder(declared[key]) !== inOrder(current[key]),
  );
}

export function pendingSettings(row: EntityRow, settings?: EntitySettings) {
  const entry = row.entry;
  if (!entry || !settings) return [];
  const current: EntitySettings = {
    name: entry.name ?? null,
    icon: entry.icon ?? null,
    area_id: entry.areaId ?? null,
    labels: [...entry.labels],
    hidden_by: (entry.hiddenBy as "user") ?? null,
    disabled_by: (entry.disabledBy as "user") ?? null,
    new_entity_id: row.id,
  };
  return differing(settings, current);
}

/** The rows whose ID, fields or state contain the search, limited to one encoded facet if given. */
export function matchingRows(rows: readonly EntityRow[], search: string, facet: string) {
  const query = search.toLowerCase();
  return rows.filter(
    (row) =>
      [row.id, ...fields.map((field) => row[field]), row.state, row.display].some((value) =>
        value.toLowerCase().includes(query),
      ) &&
      (!facet ||
        fields.some((field) =>
          facetValues(row, field).some((value) => JSON.stringify([field, value]) === facet),
        )),
  );
}
