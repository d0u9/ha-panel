import { isRecord } from "../core/record";
import type { DataSource } from "../core/subpage";

/** An identifier or a connection of a device, which another installation finds it by too. */
export type DeviceReference = Readonly<Record<string, readonly string[]>>;

/** What of a device is declared; null and an empty list take away what is set in the home. */
export interface DeviceSettings {
  name?: string | null;
  area_id?: string | null;
  labels?: readonly string[];
}

export type DeviceRule = DeviceSettings & { ref: DeviceReference };

/** The registry section's document; its areas and labels are declared elsewhere and pass through. */
export interface RegistryDocument {
  areas: unknown;
  labels: unknown;
  devices: readonly DeviceRule[];
}

export const registryFile = "registry.json";

const key = (ref: DeviceReference) => JSON.stringify(ref);

export function validDeviceReference(value: unknown): value is DeviceReference {
  return (
    isRecord(value) &&
    Object.values(value).length === 1 &&
    Object.values(value).every(
      (pair) => Array.isArray(pair) && pair.every((part) => typeof part === "string"),
    )
  );
}

export const registrySource: DataSource<RegistryDocument> = {
  id: "registry",
  dataFiles: [registryFile],
  validate(files) {
    const document = files[registryFile];
    if (
      !isRecord(document) ||
      !Array.isArray(document.devices) ||
      !document.devices.every((rule) => isRecord(rule) && validDeviceReference(rule.ref))
    )
      throw new Error("Invalid registry configuration.");
    const { areas, labels, devices } = document;
    return { areas, labels, devices };
  },
};

/** The rule of a device that any of these references may name. */
export function deviceRule(rules: readonly DeviceRule[], refs: readonly DeviceReference[]) {
  const keys = refs.map(key);
  return rules.find((rule) => keys.includes(key(rule.ref)));
}

/** Declare these settings of a device, under the reference it has or else the preferred one. */
export function changeDevice(
  document: RegistryDocument,
  refs: readonly DeviceReference[],
  settings: DeviceSettings,
): RegistryDocument {
  if (!refs.length) return document;
  const existing = deviceRule(document.devices, refs);
  const next = { ...(existing ?? { ref: refs[0] }), ...settings };
  return {
    ...document,
    devices: existing
      ? document.devices.map((rule) => (rule === existing ? next : rule))
      : [...document.devices, next],
  };
}
