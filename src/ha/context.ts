import { createContext, useContext, useSyncExternalStore } from "react";
import type { HassStore } from "./hass-store";

export const HassStoreContext = createContext<HassStore | null>(null);

export function useHassStore() {
  const store = useContext(HassStoreContext);
  if (!store) throw new Error("Home Assistant store is unavailable.");
  return store;
}

export function useConnection() {
  const store = useHassStore();
  return useSyncExternalStore(store.subscribe, () => store.get()?.connection);
}
