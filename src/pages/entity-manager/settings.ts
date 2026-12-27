import type { EntitySettings } from "../../data/entity-policy";
import text from "./en.json";

export const settingNames: Record<keyof EntitySettings, string> = {
  name: text.name,
  icon: text.icon,
  area_id: text.area,
  labels: text.labels,
  hidden_by: text.ha,
  disabled_by: text.enabled,
  new_entity_id: text.id,
};

/** The value a field shows: the draft's, where null means none, else the registry's. */
export function shown(requested: string | null | undefined, current: string | undefined) {
  return (requested === undefined ? current : requested) ?? "";
}
