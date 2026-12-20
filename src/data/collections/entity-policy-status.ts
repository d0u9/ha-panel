import { type Connection, getCollection } from "home-assistant-js-websocket";
import { referenceKey, validReference } from "../entity-policy";
import { isRecord } from "../record";

export interface PolicyStatus {
  error?: string;
  failures: Readonly<Record<string, readonly string[]>>;
}

export function decodePolicyStatus(value: unknown): PolicyStatus {
  if (!isRecord(value) || !Array.isArray(value.failures)) throw new Error("Invalid policy status.");
  const failures = Object.fromEntries(
    value.failures.map((failure) => {
      if (
        !isRecord(failure) ||
        !validReference(failure.ref) ||
        !isRecord(failure.errors) ||
        Object.values(failure.errors).some((message) => typeof message !== "string")
      )
        throw new Error("Invalid policy status.");
      return [referenceKey(failure.ref), Object.values(failure.errors) as string[]];
    }),
  );
  return { error: typeof value.error === "string" ? value.error : undefined, failures };
}

export function entityPolicyStatusCollection(connection: Connection) {
  return getCollection<PolicyStatus>(
    connection,
    "_haPanel/entity-policy/status",
    undefined,
    async (conn, store) => {
      try {
        return await conn.subscribeMessage<unknown>(
          (message) => {
            try {
              store.setState(decodePolicyStatus(message), true);
            } catch {
              store.setState({ error: "Invalid policy status.", failures: {} }, true);
            }
          },
          { type: "ha_panel/entity_policy_status" },
        );
      } catch {
        store.setState({ error: "Policy status unavailable.", failures: {} }, true);
        return () => {};
      }
    },
  );
}
