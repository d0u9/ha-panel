import type { Channel } from "../core/channel";
import { messageOf } from "../core/error";
import type { Logger } from "../core/log";

export interface Answer<T> {
  value: T;
  /** Whether the backend gave no answer that can be read; `value` then is the empty one. */
  failed: boolean;
}

interface Question<T> {
  /** Names the question with all it asks about. */
  key: string;
  ask: () => Promise<unknown>;
  decode: (value: unknown) => T;
  empty: T;
  /** What the user is without when it fails, for the log. */
  failure: string;
}

/** One answer of the backend, shared by all who ask the same and asked again after a reconnect. */
export function sharedAnswer<T>(channel: Channel, question: Question<T>, logger: Logger) {
  const load = async (): Promise<Answer<T>> => {
    try {
      return { value: question.decode(await question.ask()), failed: false };
    } catch (error) {
      logger.warning(question.failure, { error: messageOf(error) });
      return { value: question.empty, failed: true };
    }
  };
  return channel.shared(question.key, load, async () => () => {});
}
