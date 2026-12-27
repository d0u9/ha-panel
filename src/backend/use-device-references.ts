import { useMemo } from "react";
import { type Channel, useShared } from "../core/channel";
import { messageOf } from "../core/error";
import { type Logger, useLogger } from "../core/log";
import { isRecord } from "../core/record";
import { useChannel } from "../ha/channel";
import { askDeviceReferences } from "./api";

type References = Readonly<Record<string, readonly unknown[]>>;

const none: References = {};

export function decodeReferences(value: unknown): References {
  if (!isRecord(value) || !Object.values(value).every(Array.isArray))
    throw new Error("Invalid device references.");
  return value as References;
}

function sharedReferences(channel: Channel, ids: readonly string[], logger: Logger) {
  const load = () =>
    askDeviceReferences(channel, ids)
      .then(decodeReferences)
      .catch((error: unknown) => {
        logger.warning("Devices cannot be edited", { error: messageOf(error) });
        return none;
      });
  return channel.shared(`device-references/${ids.join()}`, load, async () => () => {});
}

/** What a declaration can name each of these devices by; one no other home finds again has nothing. */
export function useDeviceReferences(ids: readonly string[]) {
  const channel = useChannel();
  const logger = useLogger();
  const shared = useMemo(
    () => (channel ? sharedReferences(channel, ids, logger) : undefined),
    [channel, ids, logger],
  );
  return useShared(shared, none);
}
