import { type Connection, getCollection } from "home-assistant-js-websocket";
import { useMemo, useSyncExternalStore } from "react";
import type { Channel } from "../core/channel";
import { useConnection, useHassStore } from "./context";
import text from "./en.json";
import { errorMessage } from "./error";
import type { HassSnapshot } from "./host";

/** What to say while there is no connection to ask over. */
export const notConnected = text.notConnected;

function explained(error: unknown): never {
  throw new Error(errorMessage(error, "The request failed."));
}

export function createChannel(
  connection: Connection,
  hass: () => HassSnapshot | undefined,
): Channel {
  return {
    async request(path, init) {
      const fetchWithAuth = hass()?.fetchWithAuth;
      if (!fetchWithAuth) throw new Error("Panel authentication is unavailable.");
      return fetchWithAuth(path, init);
    },
    ask: (message) => connection.sendMessagePromise(message).catch(explained),
    listen: (message, receive) => connection.subscribeMessage(receive, message).catch(explained),
    shared: (key, load, follow) =>
      getCollection(connection, `_haPanel/${key}`, load && (() => load()), (_connection, store) =>
        follow((value) => store.setState(value, true)),
      ),
  };
}

/** Undefined until Home Assistant is connected. */
export function useChannel() {
  const store = useHassStore();
  const connection = useConnection();
  const signedIn = useSyncExternalStore(store.subscribe, () => !!store.get()?.fetchWithAuth);
  return useMemo(
    () => (connection && signedIn ? createChannel(connection, store.get) : undefined),
    [connection, signedIn, store],
  );
}
