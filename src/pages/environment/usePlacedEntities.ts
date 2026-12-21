import type { HassEntityState, HassEntityStates } from "home-assistant-js-websocket";
import { useMemo } from "react";
import {
  bindState,
  displayState,
  entityMetadata,
  entityName,
  stateText,
} from "../../binding/state";
import { useAllStates, useEntities, useStateFormatter } from "../../data/hass-hooks";
import { useEntityPolicy } from "../../data/use-entity-policy";
import { floorPins, type Layout, markerDisplayName, placedPoints } from "./layout/model";

export function usePlacedEntities(layout: Layout, editing = false) {
  const points = useMemo(() => placedPoints(layout), [layout]);
  const ids = useMemo(() => Object.keys(points), [points]);
  const states = useEntities(ids);

  const { policy } = useEntityPolicy();
  const format = useStateFormatter();
  return ids
    .map((id, index) => entityReading(id, states[index], format))
    .filter((reading) => editing || policy.visible(reading.id));
}

type StateFormatter = (state: HassEntityState) => string;

function entityReading(id: string, state?: HassEntityState, format?: StateFormatter) {
  const binding = bindState(state);
  return {
    id,
    name: entityName(id, state),
    display: displayState(state, format),
    stateText: stateText(state?.state) ?? (state ? "Invalid" : "Missing"),
    metadata: binding.ok ? binding.metadata : entityMetadata(state),
    binding,
  };
}

export type EntityReading = ReturnType<typeof entityReading>;

export function allEntityReadings(
  states: HassEntityStates,
  format?: StateFormatter,
): EntityReading[] {
  return Object.entries(states).map(([id, state]) => entityReading(id, state, format));
}

/** Every live entity the entity policy shows; `visible` may include an unsaved draft. */
export function useRoomEntities(visible: (id: string) => boolean) {
  const states = useAllStates();
  const format = useStateFormatter();
  return useMemo(
    () => allEntityReadings(states, format).filter((reading) => visible(reading.id)),
    [states, format, visible],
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
