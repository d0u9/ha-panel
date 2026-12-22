import { useMemo } from "react";
import { bindEntity, displayText, metadataOf, valueText } from "../../binding/state";
import type { Entities, Entity } from "../../core/entity";
import { useEntityPolicy } from "../../data/use-entity-policy";
import { useAllEntities, useEntities, useEntityFormatter } from "../../ha/home";
import { floorPins, type Layout, markerDisplayName, placedPoints } from "./layout/model";

export function usePlacedEntities(layout: Layout, editing = false) {
  const points = useMemo(() => placedPoints(layout), [layout]);
  const ids = useMemo(() => Object.keys(points), [points]);
  const entities = useEntities(ids);

  const { policy } = useEntityPolicy();
  const format = useEntityFormatter();
  return ids
    .map((id, index) => entityReading(id, entities[index], format))
    .filter((reading) => editing || policy.visible(reading.id));
}

type EntityFormatter = Parameters<typeof displayText>[1];

function entityReading(id: string, entity?: Entity, format?: EntityFormatter) {
  return {
    id,
    name: entity?.name ?? id,
    display: displayText(entity, format),
    stateText: valueText(entity),
    metadata: metadataOf(entity),
    binding: bindEntity(entity),
  };
}

export type EntityReading = ReturnType<typeof entityReading>;

export function allEntityReadings(entities: Entities, format?: EntityFormatter): EntityReading[] {
  return Object.entries(entities).map(([id, entity]) => entityReading(id, entity, format));
}

/** Every live entity the entity policy shows; `visible` may include an unsaved draft. */
export function useRoomEntities(visible: (id: string) => boolean) {
  const entities = useAllEntities();
  const format = useEntityFormatter();
  return useMemo(
    () => allEntityReadings(entities, format).filter((reading) => visible(reading.id)),
    [entities, format, visible],
  );
}

export function canShowEntity({ binding }: EntityReading, admin: boolean) {
  return admin || binding.ok || binding.issue !== "missing";
}

export function useFloorPins(layout: Layout, admin: boolean, editing = false) {
  const entities = usePlacedEntities(layout, editing);
  const pins = useMemo(() => floorPins(layout), [layout]);
  const byId = new Map(entities.map((entity) => [entity.id, entity]));
  return pins.flatMap((pin) => {
    const readings = pin.members.flatMap((id) => byId.get(id) ?? []);
    const primary = byId.get(pin.primary) ?? readings[0];
    if (!primary || !readings.some((reading) => canShowEntity(reading, admin))) return [];
    return [
      {
        ...pin,
        members: readings.map((reading) => reading.id),
        name: markerDisplayName(pin.name, primary.name),
        reading: primary,
        readings,
      },
    ];
  });
}
