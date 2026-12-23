import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import type { Channel } from "../core/channel";
import { messageOf } from "../core/error";
import { useLogger } from "../core/log";
import type { DataSource, PageData } from "../core/subpage";
import { useChannel } from "../ha/channel";
import { channelFetch, listenForSaves, pageFolder, panelFiles } from "./api";
import { loadPageData } from "./load";

const loading: PageData<never> = { status: "loading" };

/** One section's data, loaded again after each save of it and after a reconnect. */
export function sharedPageData<T>(channel: Channel, page: DataSource<T>) {
  const folder = pageFolder(page.id);
  const fetchFn = channelFetch(channel);
  let latest: Promise<PageData<T>>;
  function refresh() {
    const request: Promise<PageData<T>> = loadPageData(page, folder, fetchFn).then((value) =>
      request === latest ? value : latest,
    );
    latest = request;
    return request;
  }
  return channel.shared(`data/${folder}`, refresh, async (publish) => {
    const cancel = await listenForSaves(channel, (section) => {
      if (section === page.id) void refresh().then(publish);
    });
    void refresh().then(publish);
    return cancel;
  });
}

export function usePanelData<T>(page: DataSource<T>) {
  const channel = useChannel();
  const shared = useMemo(
    () => (channel ? sharedPageData(channel, page) : undefined),
    [channel, page],
  );
  const data = useSyncExternalStore(
    (notify) => shared?.subscribe(notify) ?? (() => {}),
    () => shared?.state ?? loading,
  );
  const [lastReady, setLastReady] = useState<PageData<T>>(loading);
  if (data.status === "ready" && data !== lastReady) setLastReady(data);
  // Keep the editor mounted across refresh failures.
  return {
    data: data.status === "ready" || lastReady.status !== "ready" ? data : lastReady,
    refreshError:
      lastReady.status === "ready" && data.status === "error" ? data.message : undefined,
    reload: async (): Promise<PageData<T>> => {
      await shared?.refresh();
      return shared?.state ?? loading;
    },
  };
}

export function usePanelFileAccess() {
  const channel = useChannel();
  return useMemo(() => panelFiles(channel), [channel]);
}

export function usePanelImage(url: URL, refreshed: object) {
  const access = usePanelFileAccess();
  const logger = useLogger();
  const [result, setResult] = useState<{ source: string; refreshed: object; url?: URL }>();
  const source = url.href;
  useEffect(() => {
    let active = true;
    let objectUrl: string | undefined;
    void access
      .read(new URL(source))
      .then((blob) => {
        if (!active) return;
        objectUrl = URL.createObjectURL(blob);
        setResult({ source, refreshed, url: new URL(objectUrl) });
      })
      .catch((error: unknown) => {
        logger.warning("Image not loaded", { source, error: messageOf(error) });
        if (active) setResult({ source, refreshed });
      });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [access, logger, source, refreshed]);
  return result?.source === source && result.refreshed === refreshed ? result : undefined;
}
