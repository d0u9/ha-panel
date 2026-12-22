/** Home Assistant's own list of automations. */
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
