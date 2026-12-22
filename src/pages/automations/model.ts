import type { Automation } from "../../core/entity";
import type { RegistryModel } from "../../data/registry-model";
import { automationPath } from "../../ha/automations";
import type { SortValue } from "../../theme/sort";

export function automationRows(
  automations: readonly Automation[],
  registry: RegistryModel,
  visible: (id: string) => boolean,
) {
  return automations
    .filter(({ id }) => visible(id))
    .map((automation) => ({
      ...automation,
      href: automationPath(automation.id, registry.entity(automation.id)?.uniqueId),
      area: registry.area(automation.id)?.name,
      labels: registry
        .tags(automation.id)
        .map((label) => label.name)
        .join(", "),
    }));
}

export type AutomationRow = ReturnType<typeof automationRows>[number];
export const columns = ["name", "status", "lastTriggered", "area", "labels"] as const;
export type Column = (typeof columns)[number];

export function sortValue(row: AutomationRow, column: Column): SortValue {
  return row[column] || undefined;
}
