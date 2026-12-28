import { useMemo } from "react";
import { useShared } from "../core/channel";
import { useLogger } from "../core/log";
import { isRecord } from "../core/record";
import { useChannel } from "../ha/channel";
import { askDeviceReferences } from "./api";
import { type Answer, sharedAnswer } from "./shared-answer";

type References = Readonly<Record<string, readonly unknown[]>>;

const empty: References = {};
const waiting: Answer<References> = { value: empty, failed: false };

export function decodeReferences(value: unknown): References {
  if (!isRecord(value) || !Object.values(value).every(Array.isArray))
    throw new Error("Invalid device references.");
  return value as References;
}

/** What a declaration can name each of these devices by; one no other home finds again has nothing. */
export function useDeviceReferences(ids: readonly string[]) {
  const channel = useChannel();
  const logger = useLogger();
  const shared = useMemo(
    () =>
      channel &&
      sharedAnswer(
        channel,
        {
          key: `device-references/${ids.join()}`,
          ask: () => askDeviceReferences(channel, ids),
          decode: decodeReferences,
          empty,
          failure: "Devices cannot be edited",
        },
        logger,
      ),
    [channel, ids, logger],
  );
  return useShared(shared, waiting);
}
