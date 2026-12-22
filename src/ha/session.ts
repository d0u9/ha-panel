import { useMemo, useSyncExternalStore } from "react";
import type { Mount, User } from "../core/session";
import { useHassStore } from "./context";
import { toMounts } from "./host";

export function useUser(): User | undefined {
  const store = useHassStore();
  const user = useSyncExternalStore(store.subscribe, () => store.get()?.user);
  return useMemo(() => user && { id: user.id, admin: user.is_admin === true }, [user]);
}

export function useDarkMode() {
  const store = useHassStore();
  return useSyncExternalStore(store.subscribe, () => store.get()?.themes?.darkMode === true);
}

/** This panel's pages in Home Assistant's navigation. */
export function useMounts(): readonly Mount[] {
  const store = useHassStore();
  const panels = useSyncExternalStore(store.subscribe, () => store.get()?.panels);
  return useMemo(() => toMounts(panels), [panels]);
}
