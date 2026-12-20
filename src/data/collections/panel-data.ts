import { type Connection, getCollection } from "home-assistant-js-websocket";
import type { DataSubpage, PageData } from "../../core/subpage";
import { loadPageData } from "../load";

export function panelDataCollection(
  connection: Connection,
  page: DataSubpage<unknown>,
  folder: string,
  fetchFn: typeof fetch,
) {
  let latest: Promise<PageData<unknown>>;
  function refresh() {
    const request: Promise<PageData<unknown>> = loadPageData(page, folder, fetchFn).then((value) =>
      request === latest ? value : latest,
    );
    latest = request;
    return request;
  }
  return getCollection(connection, `_haPanel/data/${folder}`, refresh, async (conn, store) => {
    const unsubscribe = await conn.subscribeMessage<{ section: string }>(
      (event) => {
        if (event.section === page.id) void refresh().then((value) => store.setState(value, true));
      },
      { type: "ha_panel/subscribe" },
    );
    void refresh().then((value) => store.setState(value, true));
    return unsubscribe;
  });
}
