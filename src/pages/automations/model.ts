import type { HassEntityStates } from "home-assistant-js-websocket";
import { automationState, entityName } from "../../binding/state";
import type { RegistryModel } from "../../data/registry-model";
import type { SortValue } from "../../theme/sort";

export const automationsPath = "/config/automation";

/**
 * HA's own page for one automation. HA's editor opens by unique ID and itself switches to its
 * read-only view for one declared outside automations.yaml; one without an ID has only that view.
 */
export function automationPath(entityId: string, uniqueId?: string) {
  return uniqueId
    ? `${automationsPath}/edit/${encodeURIComponent(uniqueId)}`
    : `${automationsPath}/show/${encodeURIComponent(entityId)}`;
}

export function automationRows(
  states: HassEntityStates,
  registry: RegistryModel,
  visible: (id: string) => boolean,
) {
  return Object.keys(states).flatMap((id) => {
    const automation = automationState(states[id]);
    if (!automation || !visible(id)) return [];
    return [
      {
        id,
        name: entityName(id, states[id]),
        href: automationPath(id, registry.entity(id)?.uniqueId),
        status: automation.status,
        lastTriggered: automation.lastTriggered,
        area: registry.area(id)?.name,
        labels: registry
          .tags(id)
          .map((label) => label.name)
          .join(", "),
      },
    ];
  });
}

export type AutomationRow = ReturnType<typeof automationRows>[number];
export const columns = ["name", "status", "lastTriggered", "area", "labels"] as const;
export type Column = (typeof columns)[number];

export function sortValue(row: AutomationRow, column: Column): SortValue {
  return row[column] || undefined;
}
