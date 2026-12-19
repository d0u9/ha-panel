import { groupings, groupReadings } from "../list/grouping/registry";
import type { GroupContext } from "../list/grouping/types";
import type { EntityReading } from "../usePlacedEntities";

export function roomHistoryGroups(readings: readonly EntityReading[], context: GroupContext) {
  return groupReadings(readings, groupings.room, context, "").map((room) => ({
    id: room.id,
    name: room.name,
    cards: groupReadings(room.readings, groupings.type, context, "").flatMap((type) => {
      const byUnit = new Map<string | undefined, EntityReading[]>();
      for (const reading of type.readings) {
        const unit = reading.metadata.unit;
        const members = byUnit.get(unit);
        if (members) members.push(reading);
        else byUnit.set(unit, [reading]);
      }
      return Array.from(byUnit, ([unit, readings]) => ({
        id: JSON.stringify([type.id, unit]),
        name: type.name,
        unit,
        readings: readings
          .slice()
          .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id)),
      }));
    }),
  }));
}

export type RoomHistoryCard = ReturnType<typeof roomHistoryGroups>[number]["cards"][number];
