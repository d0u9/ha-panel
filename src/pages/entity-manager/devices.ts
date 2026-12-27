import type { DeviceRegistryEntry } from "../../core/registry";
import type { DeviceRule, DeviceSettings } from "../../data/device-rules";
import type { RegistryModel } from "../../data/registry-model";
import type { SortColumn } from "./columns";
import text from "./en.json";
import { differing } from "./model";

export function deviceRows(
  registry: RegistryModel,
  ruleOf: (id: string) => DeviceRule | undefined,
  known: (id: string) => boolean,
) {
  return registry.devices().map((device) => {
    const rule = ruleOf(device.id);
    const labelIds = rule?.labels ?? device.labels;
    const ownLabels = registry.labels(labelIds);
    const areaId = rule?.area_id === undefined ? device.areaId : rule.area_id;
    return {
      id: device.id,
      key: `device/${device.id}`,
      device,
      rule,
      settable: known(device.id),
      labelIds,
      ownLabels,
      tags: ownLabels.map((label) => label.name),
      name: rule?.name ?? device.name,
      area: areaId ? registry.areaName(areaId) : text.none,
      integration: device.integrationDomains.join(", ") || text.none,
      description: [device.manufacturer, device.model].filter(Boolean).join(" · "),
    };
  });
}

export type DeviceRow = ReturnType<typeof deviceRows>[number];

/** What a device shows in a column; those about entities only stay empty. */
export function deviceValue(row: DeviceRow, column: SortColumn): string {
  switch (column) {
    case "name":
    case "area":
    case "integration":
      return row[column];
    case "labels":
      return row.tags.join(", ") || text.none;
    default:
      return "";
  }
}

export function pendingDevice(device: DeviceRegistryEntry, rule?: DeviceRule) {
  if (!rule) return [];
  const { ref: _, ...declared } = rule;
  const current: DeviceSettings = {
    name: device.name,
    area_id: device.areaId ?? null,
    labels: device.labels,
  };
  return differing<DeviceSettings>(declared, current);
}
