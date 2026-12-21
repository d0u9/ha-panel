import type { HassEntityStates } from "home-assistant-js-websocket";
import { entityDetails, entityName } from "../../binding/state";
import { referenceFor } from "../../data/entity-policy";
import type { RegistryModel } from "../../data/registry-model";

export interface Choice {
  value: unknown;
  label: string;
}

export function createDistributionChoices(states: HassEntityStates, registry: RegistryModel) {
  const ids = [...new Set([...registry.entityIds(), ...Object.keys(states)])];
  const named = (id: string) => registry.entity(id)?.name ?? entityName(id, states[id]);
  const references = ids.map((id) => ({
    value: referenceFor(id, registry),
    label: `${named(id)} (${id})`,
  }));
  const names = ids.map((id) => ({ value: named(id), label: named(id) }));
  const devices = ids.flatMap((id) => {
    const device = registry.device(id);
    return device ? [{ value: device.id, label: device.name }] : [];
  });
  const attributes = [
    ...new Set(
      Object.values(states).flatMap((state) => Object.keys(entityDetails(state).details ?? {})),
    ),
  ].sort();
  const namedOptions = (items: readonly { id: string; name: string }[]) =>
    items.map((item) => ({ value: item.id, label: item.name }));
  const unique = (items: Choice[]) => [
    ...new Map(items.map((item) => [JSON.stringify(item.value), item])).values(),
  ];
  const values: Record<string, Choice[]> = {
    "/ref": references,
    "/entity_id": ids.map((id) => ({ value: id, label: `${named(id)} (${id})` })),
    "/domain": unique(
      ids.map((id) => ({ value: id.split(".", 1)[0], label: id.split(".", 1)[0] })),
    ),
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
    forField: (path: string): Choice[] => values[path] ?? [],
    attributeChoices: attributes.map((value) => ({ value, label: value })),
  };
}

export type DistributionChoices = ReturnType<typeof createDistributionChoices>;
