import type { HassEntityStates } from "home-assistant-js-websocket";
import { createContext, useContext, useMemo, useSyncExternalStore } from "react";
import type { PanelRegistry } from "../core/panel";
import {
  type HassStore,
  type SameState,
  selectDomain,
  selectEntities,
  selectStates,
} from "./hass-store";

const emptyStates: HassEntityStates = {};
const emptyPanels: PanelRegistry = {};
export const HassStoreContext = createContext<HassStore | null>(null);

export function useHassStore() {
  const store = useContext(HassStoreContext);
  if (!store) throw new Error("Home Assistant store is unavailable.");
  return store;
}

export function useEntity(id: string) {
  const store = useHassStore();
  return useSyncExternalStore(store.subscribe, () => store.get()?.states[id]);
}

/** Read entity existence at action time, without subscribing to every state. */
export function useEntityExists() {
  return useHassStore().hasEntity;
}

// Keep ids referentially stable (for example with useMemo) so the snapshot cache persists.
export function useEntities(ids: readonly string[]) {
  const store = useHassStore();
  const getSnapshot = useMemo(() => selectEntities(store, ids), [store, ids]);
  return useSyncExternalStore(store.subscribe, getSnapshot);
}

export function useDomainStates(domain: string) {
  const store = useHassStore();
  const getSnapshot = useMemo(() => selectDomain(store, domain), [store, domain]);
  return useSyncExternalStore(store.subscribe, getSnapshot);
}

/** Every state, followed only as far as `same` (a constant function) tells two apart. */
export function useStatesBy(same: SameState) {
  const store = useHassStore();
  const getSnapshot = useMemo(() => selectStates(store, "", same), [store, same]);
  return useSyncExternalStore(store.subscribe, getSnapshot);
}

export function useAllStates() {
  const store = useHassStore();
  return useSyncExternalStore(store.subscribe, () => store.get()?.states ?? emptyStates);
}

export function useUser() {
  const store = useHassStore();
  return useSyncExternalStore(store.subscribe, () => store.get()?.user);
}

export function useDarkMode() {
  const store = useHassStore();
  return useSyncExternalStore(store.subscribe, () => store.get()?.themes?.darkMode === true);
}

export function usePanels() {
  const store = useHassStore();
  return useSyncExternalStore(store.subscribe, () => store.get()?.panels ?? emptyPanels);
}

export function useStateFormatter() {
  const store = useHassStore();
  return useSyncExternalStore(store.subscribe, () => store.get()?.formatEntityState);
}
