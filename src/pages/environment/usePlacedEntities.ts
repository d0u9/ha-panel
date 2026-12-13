import { useMemo } from "react";
import { bindState } from "../../binding/state";
import { useEntities } from "../../data/hass-hooks";
import { entityName } from "./entities";
import { floorPins, type Layout, placedPoints } from "./layout/model";

export function usePlacedEntities(layout: Layout) {
  const points = useMemo(() => placedPoints(layout), [layout]);
  const ids = useMemo(() => Object.keys(points), [points]);
  const states = useEntities(ids);

  return ids.map((id, index) => ({
    id,
    name: entityName(id, states[index]),
    stateText: states[index]?.state ?? "Missing",
    binding: bindState(states[index]),
  }));
}

export type PlacedEntity = ReturnType<typeof usePlacedEntities>[number];

export function canShowEntity({ binding }: PlacedEntity, admin: boolean) {
  return admin || binding.ok || binding.issue !== "missing";
}

export function useFloorPins(layout: Layout, admin: boolean) {
  const entities = usePlacedEntities(layout);
  const pins = useMemo(() => floorPins(layout), [layout]);
  const byId = new Map(entities.map((entity) => [entity.id, entity]));
  return pins.flatMap((pin) => {
    const readings = pin.members.flatMap((id) => byId.get(id) ?? []);
    const primary = byId.get(pin.primary);
    if (!primary || !readings.some((reading) => canShowEntity(reading, admin))) return [];
    return [{ ...pin, name: pin.name ?? primary.name, reading: primary, readings }];
  });
}
