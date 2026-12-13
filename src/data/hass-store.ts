import type { Connection, HassEntityState, HassEntityStates } from "home-assistant-js-websocket";
import type { PanelRegistry } from "../core/panel";

export interface HassSnapshot {
  states: HassEntityStates;
  connection?: Connection;
  panels?: PanelRegistry;
  user: { is_admin: boolean };
  themes?: { darkMode?: boolean };
}

export function createHassStore() {
  let current: HassSnapshot | undefined;
  const listeners = new Set<() => void>();

  return {
    get: () => current,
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
