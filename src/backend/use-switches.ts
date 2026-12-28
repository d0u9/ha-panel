import { useEffect, useMemo, useRef } from "react";
import { useShared } from "../core/channel";
import { useLogger } from "../core/log";
import { isTexts } from "../core/record";
import { notConnected, useChannel } from "../ha/channel";
import { askSwitch, askSwitchable } from "./api";
import { type Answer, sharedAnswer } from "./shared-answer";

const empty: readonly string[] = [];
const waiting: Answer<readonly string[]> = { value: empty, failed: false };

export function decodeSwitchable(value: unknown): readonly string[] {
  if (!isTexts(value)) throw new Error("Invalid list of switches.");
  return value;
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
    () =>
      channel &&
      sharedAnswer(
        channel,
        {
          key: `switchable/${ids.join()}`,
          ask: () => askSwitchable(channel, ids),
          decode: decodeSwitchable,
          empty,
          failure: "Controls are not shown",
        },
        logger,
      ),
    [channel, ids, logger],
  );
  const asked = useRef(present);
  useEffect(() => {
    if (asked.current === present) return;
    asked.current = present;
    void shared?.refresh();
  }, [shared, present]);
  const { value: switchable } = useShared(shared, waiting);
  return {
    switchable,
    async onSwitch(id: string, on: boolean) {
      if (!channel) throw new Error(notConnected);
      await askSwitch(channel, id, on);
    },
  };
}
