import type { HassEntityState, HassEntityStates } from "home-assistant-js-websocket";
import { useMemo } from "react";
import { bindState, entityMetadata, entityName, stateText } from "../../binding/state";
import { useAllStates, useEntities } from "../../data/hass-hooks";
import { floorPins, type Layout, markerDisplayName, placedPoints } from "./layout/model";

export function usePlacedEntities(layout: Layout) {
  const points = useMemo(() => placedPoints(layout), [layout]);
  const ids = useMemo(() => Object.keys(points), [points]);
  const states = useEntities(ids);

  return ids.map((id, index) => entityReading(id, states[index]));
}

function entityReading(id: string, state?: HassEntityState) {
  const binding = bindState(state);
  return {
    id,
    name: entityName(id, state),
    stateText: stateText(state?.state) ?? (state ? "Invalid" : "Missing"),
    metadata: binding.ok ? binding.metadata : entityMetadata(state),
    binding,
  };
}

export type EntityReading = ReturnType<typeof entityReading>;

export function allEntityReadings(states: HassEntityStates): EntityReading[] {
  return Object.entries(states).map(([id, state]) => entityReading(id, state));
}

export function useRoomEntities() {
  const states = useAllStates();
  return useMemo(() => allEntityReadings(states), [states]);
}

export function canShowEntity({ binding }: EntityReading, admin: boolean) {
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
    return [
      { ...pin, name: markerDisplayName(pin.name, primary.name), reading: primary, readings },
    ];
  });
}
