import type { NamedReference } from "../core/reference";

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

function index<T extends { id: string }>(records: readonly T[]) {
  return new Map(records.map((record) => [record.id, record]));
}

function deviceMembers(entities: readonly EntityRegistryEntry[]) {
  const entitiesByDevice = new Map<string, string[]>();
  for (const entity of entities) {
    if (!entity.deviceId) continue;
    const members = entitiesByDevice.get(entity.deviceId);
    if (members) members.push(entity.id);
    else entitiesByDevice.set(entity.deviceId, [entity.id]);
  }

  return entitiesByDevice;
}

function named(id: string, entries: ReadonlyMap<string, NamedReference>) {
  return { id, name: entries.get(id)?.name ?? id };
}

export function createRegistryModel(entries: RegistryEntries) {
  const entities = index(entries.entities);
  const devices = index(entries.devices);
  const areas = index(entries.areas);
  const floors = index(entries.floors);
  const labels = index(entries.labels);
  const entitiesByDevice = deviceMembers(entries.entities);

  function deviceArea(deviceId?: string) {
    const visited = new Set<string>();
    while (deviceId && !visited.has(deviceId)) {
      visited.add(deviceId);
      const device = devices.get(deviceId);
      if (device?.areaId) return device.areaId;
      deviceId = device?.parentId;
    }
    return undefined;
  }

  function areaId(entityId: string) {
    const entity = entities.get(entityId);
    return entity?.areaId ?? deviceArea(entity?.deviceId);
  }

  return {
    entity: (id: string) => entities.get(id),
    entityIds: () => Array.from(entities.keys()),
    areaOptions: () => Array.from(areas.values()),
    labelOptions: () => Array.from(labels.values()),
    devicesForIntegration(integration: string) {
      return Array.from(devices.values())
        .filter((device) => device.integrationDomains.includes(integration))
        .map((device) => ({
          device,
          entityIds: (entitiesByDevice.get(device.id) ?? []).filter(
            (id) => !entities.get(id)?.disabledBy,
          ),
        }))
        .sort(
          (left, right) =>
            left.device.name.localeCompare(right.device.name) ||
            left.device.id.localeCompare(right.device.id),
        );
    },
    area(entityId: string) {
      const id = areaId(entityId);
      return id ? named(id, areas) : undefined;
    },
    floor(entityId: string) {
      const id = areas.get(areaId(entityId) ?? "")?.floorId;
      return id ? named(id, floors) : undefined;
    },
    device(entityId: string) {
      const id = entities.get(entityId)?.deviceId;
      return id ? named(id, devices) : undefined;
    },
    tags(entityId: string) {
      const entity = entities.get(entityId);
      const device = entity?.deviceId ? devices.get(entity.deviceId) : undefined;
      const resolvedArea = areaId(entityId);
      const area = resolvedArea ? areas.get(resolvedArea) : undefined;
      const ids = new Set([
        ...(entity?.labels ?? []),
        ...(device?.labels ?? []),
        ...(area?.labels ?? []),
      ]);
      return Array.from(ids, (id) => named(id, labels));
    },
  };
}

export type RegistryModel = ReturnType<typeof createRegistryModel>;
