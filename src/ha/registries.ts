import type { Connection } from "home-assistant-js-websocket";
import { useMemo } from "react";
import { optionalString, records, requiredString } from "../core/record";
import type { RegistryEntries, RegistryKind } from "../core/registry";
import { listCollection } from "./list";
import { useCollection } from "./use-collection";

// Some unique IDs start with a secret: those of a phone's sensors with its webhook ID, with which
// anyone can send readings for the phone. It goes no further than here.
const secretPrefix = /^[0-9a-f]{64}_/;

function identity(uniqueId: string) {
  return secretPrefix.test(uniqueId)
    ? { uniqueOnDevice: uniqueId.replace(secretPrefix, "") }
    : { uniqueId };
}

function labelIds(value: unknown): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new Error("Invalid registry labels.");
  return value.map(requiredString);
}

function identifiers(value: unknown) {
  if (value === undefined) return { integrationDomains: [] };
  if (!Array.isArray(value)) throw new Error("Invalid device identifiers.");
  const pairs = value.map((identifier) => {
    if (!Array.isArray(identifier) || identifier.length !== 2) {
      throw new Error("Invalid device identifier.");
    }
    return [requiredString(identifier[0]), requiredString(identifier[1])] as const;
  });
  return {
    integrationDomains: Array.from(new Set(pairs.map(([domain]) => domain))),
    integrationId: pairs.length === 1 ? pairs[0][1] : undefined,
  };
}

/** A label's color is written out or names one of Home Assistant's theme, whose variables reach the panel. */
function labelColor(value: unknown) {
  if (typeof value !== "string") return undefined;
  if (/^#[0-9a-f]{3,8}$/i.test(value)) return value;
  return /^[a-z]+(?:-[a-z]+)*$/.test(value) ? `var(--${value}-color)` : undefined;
}

export const registryDefinitions: {
  [K in RegistryKind]: {
    command: string;
    event: string;
    decode: (data: unknown) => RegistryEntries[K];
  };
} = {
  entities: {
    command: "config/entity_registry/list",
    event: "entity_registry_updated",
    decode: (data: unknown): RegistryEntries["entities"] =>
      records(data, ({ entity_id, ...row }) => ({
        id: requiredString(entity_id),
        registryId: requiredString(row.id),
        platform: requiredString(row.platform),
        ...identity(requiredString(row.unique_id)),
        name: optionalString(row.name),
        originalName: optionalString(row.original_name),
        icon: optionalString(row.icon),
        hiddenBy: optionalString(row.hidden_by),
        disabledBy: optionalString(row.disabled_by),
        areaId: optionalString(row.area_id),
        entityCategory: optionalString(row.entity_category),
        deviceId: optionalString(row.device_id),
        labels: labelIds(row.labels),
      })),
  },
  devices: {
    command: "config/device_registry/list",
    event: "device_registry_updated",
    decode: (data: unknown): RegistryEntries["devices"] =>
      records(data, (row) => ({
        id: requiredString(row.id),
        name:
          optionalString(row.name_by_user) ?? optionalString(row.name) ?? requiredString(row.id),
        ...identifiers(row.identifiers),
        manufacturer: optionalString(row.manufacturer),
        model: optionalString(row.model),
        softwareVersion: optionalString(row.sw_version),
        areaId: optionalString(row.area_id),
        parentId: optionalString(row.parent_device_id),
        labels: labelIds(row.labels),
      })),
  },
  areas: {
    command: "config/area_registry/list",
    event: "area_registry_updated",
    decode: (data: unknown): RegistryEntries["areas"] =>
      records(data, (row) => ({
        id: requiredString(row.area_id),
        name: requiredString(row.name),
        floorId: optionalString(row.floor_id),
        labels: labelIds(row.labels),
      })),
  },
  floors: {
    command: "config/floor_registry/list",
    event: "floor_registry_updated",
    decode: (data: unknown): RegistryEntries["floors"] =>
      records(data, (row) => ({
        id: requiredString(row.floor_id),
        name: requiredString(row.name),
      })),
  },
  labels: {
    command: "config/label_registry/list",
    event: "label_registry_updated",
    decode: (data: unknown): RegistryEntries["labels"] =>
      records(data, (row) => ({
        id: requiredString(row.label_id),
        name: requiredString(row.name),
        color: labelColor(row.color),
      })),
  },
};

export function registryCollection<K extends RegistryKind>(connection: Connection, kind: K) {
  const { command, event, decode } = registryDefinitions[kind];
  return listCollection(connection, `_haPanel/registry/${kind}`, { command, event, decode });
}

/** What Home Assistant has registered of one kind; without `enabled` it is not asked for. */
export function useRegistryEntries<K extends RegistryKind>(kind: K, enabled = true) {
  const open = useMemo(
    () => (enabled ? (connection: Connection) => registryCollection(connection, kind) : undefined),
    [enabled, kind],
  );
  return useCollection(open);
}
