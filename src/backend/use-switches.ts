import { useEffect, useMemo, useRef } from "react";
import { type Channel, useShared } from "../core/channel";
import { messageOf } from "../core/error";
import { type Logger, useLogger } from "../core/log";
import { notConnected, useChannel } from "../ha/channel";
import { askSwitch, askSwitchable } from "./api";

const none: readonly string[] = [];

export function decodeSwitchable(value: unknown): readonly string[] {
  if (!Array.isArray(value) || !value.every((id) => typeof id === "string"))
    throw new Error("Invalid list of switches.");
  return value;
}

function sharedSwitchable(channel: Channel, ids: readonly string[], logger: Logger) {
  const load = () =>
    askSwitchable(channel, ids)
      .then(decodeSwitchable)
      .catch((error: unknown) => {
        logger.warning("Controls are not shown", { error: messageOf(error) });
        return none;
      });
  return channel.shared(`switchable/${ids.join()}`, load, async () => () => {});
}

/**
 * Which of these entities the user can switch, as the backend says, and the way to do it. It asks
 * again when `present`, which names those that have a value now, changes: after a restart the home
 * brings its entities back one by one.
 */
export function useSwitches(ids: readonly string[], present: string) {
  const channel = useChannel();
  const logger = useLogger();
  const shared = useMemo(
    () => (channel ? sharedSwitchable(channel, ids, logger) : undefined),
    [channel, ids, logger],
  );
  const asked = useRef(present);
  useEffect(() => {
    if (asked.current === present) return;
    asked.current = present;
    void shared?.refresh();
  }, [shared, present]);
  const switchable = useShared(shared, none);
  return {
    switchable,
    async onSwitch(id: string, on: boolean) {
      if (!channel) throw new Error(notConnected);
      await askSwitch(channel, id, on);
    },
  };
}
