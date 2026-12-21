import type { NamedReference } from "../../../../core/reference";
import type { RegistryModel } from "../../../../data/registry-model";
import type { Layout } from "../../layout/model";
import type { EntityReading } from "../../usePlacedEntities";
import { device } from "./device";
import { marker } from "./marker";
import { none } from "./none";
import { room } from "./room";
import { tag } from "./tag";
import { byType } from "./type";
import type { GroupContext, Grouping } from "./types";

export const groupings = { room, type: byType, device, tag, marker, none } satisfies Record<
  string,
  Grouping
>;
export type GroupingId = keyof typeof groupings;
export const defaultGrouping: GroupingId = "room";

export function readingGroupContext(
  layout: Layout,
  registries: RegistryModel,
  readings: readonly EntityReading[],
): GroupContext {
  const names = new Map(readings.map(({ id, name }) => [id, name]));
  return { layout, registries, entityName: (id) => names.get(id) ?? id };
}

export interface ReadingGroup extends NamedReference {
  readings: EntityReading[];
}

export function groupReadings(
  entities: readonly EntityReading[],
  grouping: Grouping,
  context: GroupContext,
  search: string,
) {
  const groups = new Map<string, ReadingGroup>();
  const query = search.trim().toLocaleLowerCase();
  const unassigned = { id: "", name: grouping.unassigned };
  for (const entity of entities) {
    const memberships = grouping.keys(entity, context);
    const keys = memberships.length ? memberships : [unassigned];
    for (const key of keys) {
      if (
        query &&
        ![entity.name, entity.id, key.name].some((value) =>
          value.toLocaleLowerCase().includes(query),
        )
      )
        continue;
      const existing = groups.get(key.id);
      if (existing) existing.readings.push(entity);
      else groups.set(key.id, { ...key, readings: [entity] });
    }
  }
  return Array.from(groups.values()).sort((left, right) => {
    if (!left.id) return 1;
    if (!right.id) return -1;
    return left.name.localeCompare(right.name) || left.id.localeCompare(right.id);
  });
}
