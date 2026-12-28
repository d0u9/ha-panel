import { useMemo } from "react";
import { usePanelData } from "../backend/panel-data";
import { useDeviceReferences } from "../backend/use-device-references";
import {
  changeDevice,
  type DeviceSettings,
  deviceRule,
  registrySource,
  validDeviceReference,
} from "./device-rules";
import type { RegistryModel } from "./registry-model";
import { useDraft } from "./use-draft";

/** Whether it is known what a declaration can name devices by. */
function naming(found: ReturnType<typeof useDeviceReferences>) {
  if (!found) return "loading";
  return found.failed ? "failed" : "known";
}

/** The saved names, areas and labels of devices with an administrator's unsaved draft over them. */
export function useDeviceEditor(registry: RegistryModel, saveFailed: string) {
  const { data, reload } = usePanelData(registrySource);
  const { value, change, ...draft } = useDraft(registrySource, data, reload, saveFailed);
  const ids = useMemo(() => registry.devices().map(({ id }) => id), [registry]);
  const found = useDeviceReferences(ids);
  const references = (id: string) => (found?.value[id] ?? []).filter(validDeviceReference);
  return {
    ...draft,
    failed: data.status === "error",
    naming: naming(found),
    /** Whether a declaration can name the device. */
    known: (id: string) => references(id).length > 0,
    rule: (id: string) => value && deviceRule(value.devices, references(id)),
    /** Change devices; `settings` gives what to declare of each. */
    change: (devices: readonly string[], settings: (id: string) => DeviceSettings) =>
      change((document) =>
        devices.reduce((next, id) => changeDevice(next, references(id), settings(id)), document),
      ),
  };
}

export type DeviceEditor = ReturnType<typeof useDeviceEditor>;
