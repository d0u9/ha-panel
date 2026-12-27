import type { NamedReference } from "./reference";

export interface EntityRegistryEntry {
  id: string;
  platform?: string;
  uniqueId?: string;
  /** In place of uniqueId where that holds a secret: what identifies it on its device. */
  uniqueOnDevice?: string;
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
  /** The ID its integration gave it; it stays when Home Assistant is installed anew. */
  integrationId?: string;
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

export interface LabelRegistryEntry extends NamedReference {
  /** As CSS writes it. */
  color?: string;
}

export interface RegistryEntries {
  entities: readonly EntityRegistryEntry[];
  devices: readonly DeviceRegistryEntry[];
  areas: readonly AreaRegistryEntry[];
  floors: readonly NamedReference[];
  labels: readonly LabelRegistryEntry[];
}

export type RegistryKind = keyof RegistryEntries;
