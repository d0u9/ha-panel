import type { HassEntityState, HassEntityStates } from "home-assistant-js-websocket";
import { createEntityCache } from "./entity";
import type { HassSnapshot } from "./host";

export function createHassStore() {
  let current: HassSnapshot | undefined;
  const listeners = new Set<() => void>();

  return {
    ...createEntityCache(),
    get: () => current,
    hasEntity: (id: string) => current !== undefined && Object.hasOwn(current.states, id),
    set(next: HassSnapshot | undefined) {
      if (Object.is(current, next)) return;
      current = next;
      for (const listener of listeners) listener();
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

export type HassStore = ReturnType<typeof createHassStore>;

export function selectEntities(store: HassStore, ids: readonly string[]) {
  let previous: readonly (HassEntityState | undefined)[] | undefined;
  return () => {
    const states = store.get()?.states;
    if (!previous || ids.some((id, index) => states?.[id] !== previous?.[index])) {
      previous = ids.map((id) => states?.[id]);
    }
    return previous;
  };
}

export type SameState = (next: HassEntityState, previous: HassEntityState) => boolean;

/** States by ID prefix; the same object until one appears, goes or stops being the same. */
export function selectStates(store: HassStore, prefix: string, same: SameState) {
  let source: HassEntityStates | undefined;
  let previous: HassEntityStates = {};
  return () => {
    const states = store.get()?.states;
    if (states === source) return previous;
    source = states;
    const next = Object.entries(states ?? {}).filter(([id]) => id.startsWith(prefix));
    if (
      next.length !== Object.keys(previous).length ||
      next.some(([id, state]) => !previous[id] || !same(state, previous[id]))
    ) {
      previous = Object.fromEntries(next);
    }
    return previous;
  };
}

export function selectDomain(store: HassStore, domain: string) {
  return selectStates(store, `${domain}.`, Object.is);
}
