import { useSyncExternalStore } from "react";

/** The signed-in way to the panel's own backend. */
export interface Channel {
  request(path: string, init?: RequestInit): Promise<Response>;
  /** Ask one question; a refusal rejects with an error that says why. */
  ask(message: BackendMessage): Promise<unknown>;
  /** Receive messages until the returned function is called, also after a reconnect. */
  listen(message: BackendMessage, receive: (content: unknown) => void): Promise<() => void>;
  /**
   * One value shared by everyone who uses the same key. `load` runs for the first follower and
   * after a reconnect; `follow` publishes later values until its returned function is called.
   */
  shared<T>(
    key: string,
    load: (() => Promise<T>) | undefined,
    follow: (publish: (value: T) => void) => Promise<() => void>,
  ): Shared<T>;
}

export interface BackendMessage {
  type: string;
  [field: string]: unknown;
}

export interface Shared<T> {
  readonly state: T | undefined;
  refresh(): Promise<void>;
  subscribe(listener: () => void): () => void;
}

/** Follow a shared value; `otherwise` stands for it until there is one. */
export function useShared<T>(shared: Shared<T> | undefined, otherwise: T): T {
  return useSyncExternalStore(
    (notify) => shared?.subscribe(notify) ?? (() => {}),
    () => shared?.state ?? otherwise,
  );
}
