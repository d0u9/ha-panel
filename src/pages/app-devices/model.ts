import { metadataOf, readingText } from "../../binding/state";
import type { Entity } from "../../core/entity";
import labels from "./en.json";

export function appDeviceReadings(
  ids: readonly string[],
  entities: readonly (Entity | undefined)[],
) {
  const readings = ids.map((id, index) => {
    const entity = entities[index];
    return {
      id,
      name: entity?.name ?? id,
      value: readingText(entity, entity?.text ?? labels.noState),
      battery: metadataOf(entity).deviceClass === "battery",
    };
  });
  const updatedAt = Math.max(...entities.map((entity) => entity?.updatedAt ?? -Infinity));
  return {
    otherReadings: readings.filter((reading) => !reading.battery),
    batteries: readings.filter((reading) => reading.battery),
    updatedAt: Number.isFinite(updatedAt) ? updatedAt : undefined,
  };
}
