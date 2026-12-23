import { groupBy } from "../core/group";
import { compareNamed, type NamedReference } from "../core/reference";
import type { DeviceRegistryEntry, EntityRegistryEntry, RegistryEntries } from "../core/registry";

function index<T extends { id: string }>(records: readonly T[]) {
  return new Map(records.map((record) => [record.id, record]));
}

function named(id: string, entries: ReadonlyMap<string, NamedReference>) {
  return { id, name: entries.get(id)?.name ?? id };
}

/** The area of an entity: its own, else that of its device or the nearest parent device with one. */
function areaResolver(
  entities: ReadonlyMap<string, EntityRegistryEntry>,
  devices: ReadonlyMap<string, DeviceRegistryEntry>,
) {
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
  return (entityId: string) => {
    const entity = entities.get(entityId);
    return entity?.areaId ?? deviceArea(entity?.deviceId);
  };
}

export function createRegistryModel(entries: RegistryEntries) {
  const entities = index(entries.entities);
  const devices = index(entries.devices);
  const areas = index(entries.areas);
  const floors = index(entries.floors);
  const labels = index(entries.labels);
  const byDevice = groupBy(entries.entities, ({ deviceId }) => deviceId);
  const areaId = areaResolver(entities, devices);

  return {
    entity: (id: string) => entities.get(id),
    /** What identifies an entity also after a rename or in a new installation; never a secret. */
    uniqueId(entityId: string) {
      const entity = entities.get(entityId);
      if (!entity?.uniqueOnDevice) return entity?.uniqueId;
      const device = devices.get(entity.deviceId ?? "")?.integrationId;
      return device && `${device}/${entity.uniqueOnDevice}`;
    },
    entityIds: () => Array.from(entities.keys()),
    areaOptions: () => Array.from(areas.values()),
    labelOptions: () => Array.from(labels.values()),
    devicesForIntegration(integration: string) {
      return Array.from(devices.values())
        .filter((device) => device.integrationDomains.includes(integration))
        .map((device) => ({
          device,
          entityIds: (byDevice.get(device.id) ?? [])
            .filter(({ disabledBy }) => !disabledBy)
            .map(({ id }) => id),
        }))
        .sort((left, right) => compareNamed(left.device, right.device));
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
