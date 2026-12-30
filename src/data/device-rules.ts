import { isRecord, isTexts } from "../core/record";
import type { DataSource } from "../core/subpage";

/** An identifier or a connection of a device, which another installation finds it by too. */
export type DeviceReference = Readonly<Record<string, readonly string[]>>;

/** What of a device is declared; null and an empty list take away what is set in the home. */
export interface DeviceSettings {
  name?: string | null;
  area_id?: string | null;
  labels?: readonly string[];
}

/** How the home connects to the device, if declared, is declared elsewhere and passes through. */
export type DeviceRule = DeviceSettings & { ref: DeviceReference };

/** The section's document: each device by its identifier. */
export type DeviceRules = Readonly<Record<string, DeviceRule>>;

export const devicesFile = "devices.json";

const key = (ref: DeviceReference) => JSON.stringify(ref);

export function validDeviceReference(value: unknown): value is DeviceReference {
  return (
    isRecord(value) && Object.values(value).length === 1 && Object.values(value).every(isTexts)
  );
}

export const devicesSource: DataSource<DeviceRules> = {
  id: "devices",
  dataFiles: [devicesFile],
  validate(files) {
    const document = files[devicesFile];
    if (
      !isRecord(document) ||
      !Object.values(document).every((rule) => isRecord(rule) && validDeviceReference(rule.ref))
    )
      throw new Error("Invalid device configuration.");
    return document as DeviceRules;
  },
};

/** The identifier and the rule of a device that any of these references may name. */
function found(rules: DeviceRules, refs: readonly DeviceReference[]) {
  const keys = refs.map(key);
  return Object.entries(rules).find(([, rule]) => keys.includes(key(rule.ref)));
}

export function deviceRule(rules: DeviceRules, refs: readonly DeviceReference[]) {
  return found(rules, refs)?.[1];
}

/** The identifier of a device that nobody gave one, as the backend makes it. */
const madeUpName = (ref: DeviceReference) =>
  Object.entries(ref)
    .flatMap(([kind, pair]) => [kind, ...pair])
    .join("/");

/** Declare these settings of a device, under the reference it has or else the preferred one. */
export function changeDevice(
  rules: DeviceRules,
  refs: readonly DeviceReference[],
  settings: DeviceSettings,
): DeviceRules {
  const [ref] = refs;
  if (!ref) return rules;
  const [name, rule] = found(rules, refs) ?? [madeUpName(ref), { ref }];
  return { ...rules, [name]: { ...rule, ...settings } };
}
