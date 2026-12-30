import { useMemo } from "react";
import { listenToPolicyStatus } from "../backend/api";
import { type Channel, useShared } from "../core/channel";
import { messageOf } from "../core/error";
import { type Logger, useLogger } from "../core/log";
import { isRecord, isTexts } from "../core/record";
import { useChannel } from "../ha/channel";
import text from "./en.json";

interface PolicyStatus {
  error?: string;
  /** The messages about each entity, by its name in the policy. */
  failures: Readonly<Record<string, readonly string[]>>;
}

const waiting: PolicyStatus = { failures: {} };

export function decodePolicyStatus(value: unknown): PolicyStatus {
  if (!isRecord(value) || !isRecord(value.failures)) throw new Error("Invalid policy status.");
  const failures = Object.fromEntries(
    Object.entries(value.failures).map(([name, errors]) => {
      const messages = isRecord(errors) ? Object.values(errors) : undefined;
      if (!isTexts(messages)) throw new Error("Invalid policy status.");
      return [name, messages];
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
  return useShared(shared, waiting);
}
