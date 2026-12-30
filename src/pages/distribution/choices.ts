import { type Entities, entityDomain } from "../../core/entity";
import { ownEntry } from "../../core/record";
import type { RegistryModel } from "../../data/registry-model";

export interface Choice {
  value: unknown;
  label: string;
}

/** What the hub's rules name an entity by; the format is the hub's. */
function hubReference(id: string, registry: RegistryModel) {
  const { platform, uniqueId } = registry.entity(id) ?? {};
  // What the hub resolves with Home Assistant is the unique ID there; without one, the entity ID.
  return platform && uniqueId ? { domain: entityDomain(id), platform, uniqueId } : { entityId: id };
}

export function createDistributionChoices(entities: Entities, registry: RegistryModel) {
  const ids = [...new Set([...registry.entityIds(), ...Object.keys(entities)])];
  const named = (id: string) => registry.entity(id)?.name ?? entities[id]?.name ?? id;
  const references = ids.map((id) => ({
    value: hubReference(id, registry),
    label: `${named(id)} (${id})`,
  }));
  const names = ids.map((id) => ({ value: named(id), label: named(id) }));
  const devices = ids.flatMap((id) => {
    const device = registry.device(id);
    return device ? [{ value: device.id, label: device.name }] : [];
  });
  const attributes = [
    ...new Set(Object.values(entities).flatMap(({ details }) => Object.keys(details ?? {}))),
  ].sort();
  const namedOptions = (items: readonly { id: string; name: string }[]) =>
    items.map((item) => ({ value: item.id, label: item.name }));
  const unique = (items: Choice[]) => [
    ...new Map(items.map((item) => [JSON.stringify(item.value), item])).values(),
  ];
  const values: Record<string, Choice[]> = {
    "/ref": references,
    "/entity_id": ids.map((id) => ({ value: id, label: `${named(id)} (${id})` })),
    "/domain": unique(ids.map(entityDomain).map((domain) => ({ value: domain, label: domain }))),
    "/name": unique(names),
    "/platform": unique(
      ids.flatMap((id) => {
        const platform = registry.entity(id)?.platform;
        return platform ? [{ value: platform, label: platform }] : [];
      }),
    ),
    "/device_id": unique(devices),
    "/area_id": namedOptions(registry.areaOptions()),
    "/labels": namedOptions(registry.labelOptions()),
  };
  return {
    attributeNames: attributes,
    forField: (path: string): Choice[] => ownEntry(values, path) ?? [],
    attributeChoices: attributes.map((value) => ({ value, label: value })),
  };
}

export type DistributionChoices = ReturnType<typeof createDistributionChoices>;
