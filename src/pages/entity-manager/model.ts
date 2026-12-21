import type { HassEntityStates } from "home-assistant-js-websocket";
import { entityDetails, entityName } from "../../binding/state";
import {
  type EntityRule,
  type EntitySettings,
  referenceFor,
  referenceKey,
} from "../../data/entity-policy";
import type { RegistryModel } from "../../data/registry-model";
import text from "./en.json";

export function entityRows(states: HassEntityStates, registry: RegistryModel) {
  return Array.from(new Set([...registry.entityIds(), ...Object.keys(states)]), (id) => {
    const entry = registry.entity(id);
    const live = entityDetails(states[id]);
    const tags = registry.tags(id).map((label) => label.name);
    const availability = !states[id]
      ? text.missing
      : live.unavailable
        ? text.unavailable
        : text.available;
    return {
      id,
      entry,
      ref: referenceFor(id, registry),
      name: entry?.name ?? (states[id] ? entityName(id, states[id]) : (entry?.originalName ?? id)),
      integration: entry?.platform ?? text.unregistered,
      device: registry.device(id)?.name ?? text.none,
      area: registry.area(id)?.name ?? text.none,
      floor: registry.floor(id)?.name ?? text.none,
      category: entry?.entityCategory ?? text.none,
      type: id.split(".", 1)[0],
      labels: tags.join(", ") || text.none,
      tags,
      availability,
      status: [entry?.disabledBy && text.disabled, entry?.hiddenBy && text.hidden, availability]
        .filter(Boolean)
        .join(", "),
      state: live.value ?? text.none,
      details: live.details,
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

export function unresolvedRules(rules: readonly EntityRule[], rows: readonly EntityRow[]) {
  const current = new Set(rows.map((row) => referenceKey(row.ref)));
  return rules.filter((rule) => !current.has(referenceKey(rule.ref)));
}

export function pendingSettings(row: EntityRow, settings?: EntitySettings) {
  const entry = row.entry;
  if (!entry || !settings) return [];
  const current: EntitySettings = {
    name: entry.name ?? null,
    icon: entry.icon ?? null,
    area_id: entry.areaId ?? null,
    labels: [...entry.labels].sort(),
    hidden_by: (entry.hiddenBy as "user") ?? null,
    disabled_by: (entry.disabledBy as "user") ?? null,
    new_entity_id: row.id,
  };
  return Object.entries(settings)
    .filter(
      ([key, value]) =>
        JSON.stringify(Array.isArray(value) ? [...value].sort() : value) !==
        JSON.stringify(current[key as keyof EntitySettings]),
    )
    .map(([key]) => key);
}
