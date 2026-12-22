import type { HassEntityState, HassEntityStates } from "home-assistant-js-websocket";
import type { HassSnapshot } from "../core/panel";

export function createHassStore() {
  let current: HassSnapshot | undefined;
  const listeners = new Set<() => void>();

  return {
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

/** The states of one domain; the same object until one of them changes, appears or goes. */
export function selectDomain(store: HassStore, domain: string) {
  let source: HassEntityStates | undefined;
  let previous: HassEntityStates = {};
  return () => {
    const states = store.get()?.states;
    if (states === source) return previous;
    source = states;
    const next = Object.entries(states ?? {}).filter(([id]) => id.startsWith(`${domain}.`));
    if (
      next.length !== Object.keys(previous).length ||
      next.some(([id, state]) => previous[id] !== state)
    ) {
      previous = Object.fromEntries(next);
    }
    return previous;
  };
}
