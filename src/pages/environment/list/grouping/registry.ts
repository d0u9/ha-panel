import { groupBy } from "../../../../core/group";
import { oneOf } from "../../../../core/record";
import { compareNamed, type NamedReference } from "../../../../core/reference";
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
export const isGrouping = oneOf(Object.keys(groupings) as GroupingId[]);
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
  const query = search.trim().toLocaleLowerCase();
  const unassigned = { id: "", name: grouping.unassigned };
  const memberships = entities.flatMap((entity) => {
    const keys = grouping.keys(entity, context);
    return (keys.length ? keys : [unassigned])
      .filter(
        (key) =>
          !query ||
          [entity.name, entity.id, key.name].some((value) =>
            value.toLocaleLowerCase().includes(query),
          ),
      )
      .map((key) => ({ key, entity }));
  });
  const groups = Array.from(
    groupBy(memberships, ({ key }) => key.id).values(),
    (members): ReadingGroup => ({
      ...members[0].key,
      readings: members.map(({ entity }) => entity),
    }),
  );
  return groups.sort((left, right) => {
    if (!left.id) return 1;
    if (!right.id) return -1;
    return compareNamed(left, right);
  });
}
