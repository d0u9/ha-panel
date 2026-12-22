import type { NamedReference } from "./reference";

export interface EntityRegistryEntry {
  id: string;
  platform?: string;
  uniqueId?: string;
  registryId?: string;
  name?: string;
  originalName?: string;
  icon?: string;
  hiddenBy?: string;
  disabledBy?: string;
  deviceId?: string;
  areaId?: string;
  entityCategory?: string;
  labels: readonly string[];
}

export interface DeviceRegistryEntry extends NamedReference {
  integrationDomains: readonly string[];
  manufacturer?: string;
  model?: string;
  softwareVersion?: string;
  areaId?: string;
  parentId?: string;
  labels: readonly string[];
}

export interface AreaRegistryEntry extends NamedReference {
  floorId?: string;
  labels: readonly string[];
}

export interface RegistryEntries {
  entities: readonly EntityRegistryEntry[];
  devices: readonly DeviceRegistryEntry[];
  areas: readonly AreaRegistryEntry[];
  floors: readonly NamedReference[];
  labels: readonly NamedReference[];
}

export type RegistryKind = keyof RegistryEntries;
