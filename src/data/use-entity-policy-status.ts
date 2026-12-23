import { useMemo, useSyncExternalStore } from "react";
import { listenToPolicyStatus } from "../backend/api";
import type { Channel } from "../core/channel";
import { messageOf } from "../core/error";
import { type Logger, useLogger } from "../core/log";
import { isRecord } from "../core/record";
import { useChannel } from "../ha/channel";
import text from "./en.json";
import { referenceKey, validReference } from "./entity-policy";

interface PolicyStatus {
  error?: string;
  failures: Readonly<Record<string, readonly string[]>>;
}

const waiting: PolicyStatus = { failures: {} };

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

function sharedPolicyStatus(channel: Channel, logger: Logger) {
  return channel.shared<PolicyStatus>("entity-policy/status", undefined, async (publish) => {
    try {
      return await listenToPolicyStatus(channel, (status) => {
        try {
          publish(decodePolicyStatus(status));
        } catch (error) {
          logger.warning("Unreadable policy status", { error: messageOf(error) });
          publish({ error: text.invalidPolicyStatus, failures: {} });
        }
      });
    } catch (error) {
      logger.warning("Policy status unavailable", { error: messageOf(error) });
      publish({ error: text.policyStatusUnavailable, failures: {} });
      return () => {};
    }
  });
}

export function useEntityPolicyStatus() {
  const channel = useChannel();
  const logger = useLogger();
  const shared = useMemo(
    () => (channel ? sharedPolicyStatus(channel, logger) : undefined),
    [channel, logger],
  );
  return useSyncExternalStore(
    (notify) => shared?.subscribe(notify) ?? (() => {}),
    () => shared?.state ?? waiting,
  );
}
