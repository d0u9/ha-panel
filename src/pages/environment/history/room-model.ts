import { groupBy } from "../../../core/group";
import { compareNamed } from "../../../core/reference";
import { groupings, groupReadings } from "../list/grouping/registry";
import type { GroupContext } from "../list/grouping/types";
import type { EntityReading } from "../usePlacedEntities";

export function roomHistoryGroups(readings: readonly EntityReading[], context: GroupContext) {
  return groupReadings(readings, groupings.room, context, "").map((room) => ({
    id: room.id,
    name: room.name,
    cards: groupReadings(room.readings, groupings.type, context, "").flatMap((type) => {
      const byUnit = groupBy(type.readings, ({ metadata }) => metadata.unit);
      return Array.from(byUnit, ([unit, readings]) => ({
        id: JSON.stringify([type.id, unit]),
        name: type.name,
        unit,
        readings: readings.slice().sort(compareNamed),
      }));
    }),
  }));
}

export type RoomHistoryCard = ReturnType<typeof roomHistoryGroups>[number]["cards"][number];
