import type { Connection } from "home-assistant-js-websocket";
import { useCallback } from "react";
import { isRecord, optionalString } from "../core/record";
import { reloadedCollection } from "./list";
import { useCollection } from "./use-collection";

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

/** What its author wrote about an automation, from its configuration. */
export function decodeDescription(value: unknown): string | undefined {
  if (!isRecord(value)) throw new Error("Invalid automation configuration.");
  // HA has no configuration to show for one that it could not read.
  return isRecord(value.config) ? optionalString(value.config.description) : undefined;
}

/** The descriptions by entity ID, read again when HA reloads its automations; `ids` must keep its identity. */
export function useAutomationDescriptions(ids: readonly string[]) {
  const open = useCallback(
    (connection: Connection) =>
      reloadedCollection(
        connection,
        `_haPanel/automation-descriptions/${ids.join()}`,
        "automation_reloaded",
        async (conn): Promise<ReadonlyMap<string, string | undefined>> => {
          const describe = async (id: string) =>
            decodeDescription(
              await conn.sendMessagePromise({ type: "automation/config", entity_id: id }),
            );
          return new Map(
            await Promise.all(ids.map(async (id) => [id, await describe(id)] as const)),
          );
        },
      ),
    [ids],
  );
  return useCollection(open);
}
