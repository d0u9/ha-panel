import { valueText } from "../../binding/state";
import type { Entities } from "../../core/entity";
import labels from "./en.json";
import { type Layout, placedPoints } from "./layout/model";

export interface EntityRow {
  id: string;
  name: string;
  state?: string;
  placed: boolean;
  missing: boolean;
}

export const filters = {
  all: { label: labels.all, matches: () => true },
  placed: { label: labels.placed, matches: (row: EntityRow) => row.placed },
  unplaced: { label: labels.unplaced, matches: (row: EntityRow) => !row.placed },
  missing: { label: labels.missing, matches: (row: EntityRow) => row.missing },
};

export type Filter = keyof typeof filters;

export function listEntities(entities: Entities, layout: Layout): EntityRow[] {
  const placed = placedPoints(layout);
  const ids = new Set([...Object.keys(entities), ...Object.keys(placed)]);
  return Array.from(ids, (id) => {
    const entity = entities[id];
    return {
      id,
      name: entity?.name ?? id,
      state: entity && valueText(entity),
      placed: Object.hasOwn(placed, id),
      missing: !Object.hasOwn(entities, id),
    };
  });
}

export function search(list: EntityRow[], query: string, filter: Filter): EntityRow[] {
  const term = query.trim().toLowerCase();
  return list
    .filter(
      (row) =>
        filters[filter].matches(row) &&
        (row.id.toLowerCase().includes(term) || row.name.toLowerCase().includes(term)),
    )
    .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}
