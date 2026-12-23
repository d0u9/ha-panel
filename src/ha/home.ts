import type { HassEntityState, HassEntityStates } from "home-assistant-js-websocket";
import { useMemo, useSyncExternalStore } from "react";
import type { Automation, Entities, Entity } from "../core/entity";
import { useHassStore } from "./context";
import { entityFormatter, sameAttributes, toAutomation } from "./entity";
import {
  type HassStore,
  type SameState,
  selectDomain,
  selectEntities,
  selectStates,
} from "./hass-store";

const emptyStates: HassEntityStates = {};
const entityOf = (store: HassStore, state?: HassEntityState) => state && store.toEntity(state);

function entitiesOf(store: HassStore, states: HassEntityStates): Entities {
  return Object.fromEntries(
    Object.entries(states).map(([id, state]) => [id, store.toEntity(state)]),
  );
}

export function useEntity(id: string): Entity | undefined {
  const store = useHassStore();
  return useSyncExternalStore(store.subscribe, () => entityOf(store, store.get()?.states[id]));
}

/** Read entity existence at action time, without subscribing to every state. */
export function useEntityExists() {
  return useHassStore().hasEntity;
}

// Keep ids referentially stable (for example with useMemo) so the snapshot cache persists.
export function useStates(ids: readonly string[]) {
  const store = useHassStore();
  const getSnapshot = useMemo(() => selectEntities(store, ids), [store, ids]);
  return useSyncExternalStore(store.subscribe, getSnapshot);
}

/** The entities with these IDs, in their order; the same rule for ids as useStates. */
export function useEntities(ids: readonly string[]): readonly (Entity | undefined)[] {
  const store = useHassStore();
  const states = useStates(ids);
  return useMemo(() => states.map((state) => entityOf(store, state)), [store, states]);
}

export function useDomainStates(domain: string) {
  const store = useHassStore();
  const getSnapshot = useMemo(() => selectDomain(store, domain), [store, domain]);
  return useSyncExternalStore(store.subscribe, getSnapshot);
}

export function useAutomations(): readonly Automation[] {
  const states = useDomainStates("automation");
  return useMemo(
    () => Object.values(states).flatMap((state) => toAutomation(state) ?? []),
    [states],
  );
}

function useStatesBy(same: SameState) {
  const store = useHassStore();
  const getSnapshot = useMemo(() => selectStates(store, "", same), [store, same]);
  return useSyncExternalStore(store.subscribe, getSnapshot);
}

/** Every entity, followed for its name and details only: its value may be out of date. */
export function useEntityDetails(): Entities {
  const store = useHassStore();
  const states = useStatesBy(sameAttributes);
  return useMemo(() => entitiesOf(store, states), [store, states]);
}

export function useAllEntities(): Entities {
  const store = useHassStore();
  const states = useSyncExternalStore(store.subscribe, () => store.get()?.states ?? emptyStates);
  return useMemo(() => entitiesOf(store, states), [store, states]);
}

/** Undefined when Home Assistant offers no display of its own. */
export function useEntityFormatter() {
  const store = useHassStore();
  const format = useSyncExternalStore(store.subscribe, () => store.get()?.formatEntityState);
  return useMemo(() => entityFormatter(store.stateOf, format), [store, format]);
}
