import { type Connection, getCollection } from "home-assistant-js-websocket";
import { isRecord } from "../record";
import type { RegistryEntries, RegistryKind } from "../registry-model";

function optionalString(value: unknown): string | undefined {
  if (value === null || value === undefined) return undefined;
  if (typeof value !== "string") throw new Error("Invalid registry string.");
  return value || undefined;
}

function requiredString(value: unknown) {
  const result = optionalString(value);
  if (result === undefined) throw new Error("Missing registry string.");
  return result;
}

function labelIds(value: unknown): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new Error("Invalid registry labels.");
  return value.map(requiredString);
}

function integrationDomains(value: unknown): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new Error("Invalid device identifiers.");
  const domains = value.map((identifier) => {
    if (!Array.isArray(identifier) || identifier.length !== 2) {
      throw new Error("Invalid device identifier.");
    }
    requiredString(identifier[1]);
    return requiredString(identifier[0]);
  });
  return Array.from(new Set(domains));
}

function records<T>(data: unknown, decode: (record: Record<string, unknown>) => T): T[] {
  if (!Array.isArray(data)) throw new Error("Invalid registry list.");
  return data.map((record) => {
    if (!isRecord(record)) throw new Error("Invalid registry entry.");
    return decode(record);
  });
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
        uniqueId: requiredString(row.unique_id),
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
        integrationDomains: integrationDomains(row.identifiers),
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
      })),
  },
};

export type RegistryResult<T> =
  | { status: "ready"; entries: T }
  | { status: "error" }
  | { status: "loading" };

export function registryCollection<K extends RegistryKind>(connection: Connection, kind: K) {
  const definition = registryDefinitions[kind];
  const load = async (conn: Connection): Promise<RegistryResult<RegistryEntries[K]>> => {
    try {
      return {
        status: "ready",
        entries: definition.decode(await conn.sendMessagePromise({ type: definition.command })),
      };
    } catch {
      return { status: "error" };
    }
  };
  let latest: Promise<RegistryResult<RegistryEntries[K]>>;
  function refresh(conn: Connection) {
    const request: Promise<RegistryResult<RegistryEntries[K]>> = load(conn).then((result) =>
      request === latest ? result : latest,
    );
    latest = request;
    return request;
  }
  return getCollection(connection, `_haPanel/registry/${kind}`, refresh, async (conn, store) => {
    try {
      return await conn.subscribeEvents(() => {
        void refresh(conn).then((result) => store.setState(result, true));
      }, definition.event);
    } catch {
      store.setState({ status: "error" }, true);
      return () => {};
    }
  });
}
