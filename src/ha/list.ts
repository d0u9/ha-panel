import { type Connection, getCollection } from "home-assistant-js-websocket";
import { errorMessage } from "./error";

export type CollectionResult<T> =
  | { status: "ready"; entries: T }
  | { status: "error"; message: string }
  | { status: "loading" };

/** Open a collection's stream; one that cannot be opened is shown as the collection's error. */
export async function openOrFail<T>(
  store: { setState(state: CollectionResult<T>, overwrite: boolean): void },
  open: () => Promise<() => void>,
) {
  try {
    return await open();
  } catch (error) {
    store.setState({ status: "error", message: errorMessage(error) }, true);
    return () => {};
  }
}

/** What `read` gives: read again after HA's event and after a reconnect. */
export function reloadedCollection<T>(
  connection: Connection,
  key: string,
  event: string,
  read: (connection: Connection) => Promise<T>,
) {
  const load = async (conn: Connection): Promise<CollectionResult<T>> => {
    try {
      return { status: "ready", entries: await read(conn) };
    } catch (error) {
      return { status: "error", message: errorMessage(error) };
    }
  };
  let latest: Promise<CollectionResult<T>>;
  function refresh(conn: Connection) {
    const request: Promise<CollectionResult<T>> = load(conn).then((result) =>
      request === latest ? result : latest,
    );
    latest = request;
    return request;
  }
  return getCollection(connection, key, refresh, (conn, store) =>
    openOrFail(store, () =>
      conn.subscribeEvents(() => {
        void refresh(conn).then((result) => store.setState(result, true));
      }, event),
    ),
  );
}

/** A list HA returns whole. */
export function listCollection<T>(
  connection: Connection,
  key: string,
  { command, event, decode }: { command: string; event: string; decode: (data: unknown) => T },
) {
  return reloadedCollection(connection, key, event, async (conn) =>
    decode(await conn.sendMessagePromise({ type: command })),
  );
}
