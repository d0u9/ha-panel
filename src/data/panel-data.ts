import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import type { DataSource, PageData } from "../core/subpage";
import { panelDataCollection } from "./collections/panel-data";
import { useHassStore } from "./hass-hooks";
import { dataUrl, loadPageData } from "./load";

const loading: PageData<never> = { status: "loading" };

/** HA prepends its own origin to authenticated API paths. */
export function authPath(url: URL) {
  if (url.origin !== location.origin)
    throw new Error("Panel data must use the Home Assistant origin.");
  return url.pathname + url.search;
}

export function usePanelData<T>(page: DataSource<T>) {
  const store = useHassStore();
  const connection = useSyncExternalStore(store.subscribe, () => store.get()?.connection);
  const available = useSyncExternalStore(store.subscribe, () => !!store.get()?.fetchWithAuth);
  const fetchWithAuth = useMemo<typeof fetch>(
    () => (input, init) => {
      const hass = store.get();
      if (!hass?.fetchWithAuth)
        return Promise.reject(new Error("Panel authentication is unavailable."));
      return hass.fetchWithAuth(authPath(new URL(String(input), location.origin)), init);
    },
    [store],
  );
  const folder = `/api/ha_panel/${page.id}/`;
  const collection = useMemo(
    () =>
      connection && available
        ? panelDataCollection(connection, page, folder, fetchWithAuth)
        : undefined,
    [connection, page, folder, available, fetchWithAuth],
  );
  const [fallback, setFallback] = useState<PageData<T>>(loading);
  useEffect(() => {
    if (collection || !available) return;
    let active = true;
    void loadPageData(page, folder, fetchWithAuth).then((value) => {
      if (active) setFallback(value);
    });
    return () => {
      active = false;
    };
  }, [collection, page, folder, available, fetchWithAuth]);
  const data = useSyncExternalStore(
    (notify) => collection?.subscribe(notify) ?? (() => {}),
    () => collection?.state ?? fallback,
  );
  const [lastReady, setLastReady] = useState<PageData<T>>(loading);
  if (data.status === "ready" && data !== lastReady) setLastReady(data);
  // Keep the editor mounted across refresh failures.
  return {
    data: data.status === "ready" || lastReady.status !== "ready" ? data : lastReady,
    refreshError:
      lastReady.status === "ready" && data.status === "error" ? data.message : undefined,
    reload: async () => {
      if (collection) {
        await collection.refresh();
        return collection.state;
      }
      return fallback;
    },
  };
}

function savedVersion(response: Response | undefined) {
  if (!response?.ok)
    throw new Error(
      response?.status === 412
        ? "Configuration changed. Reload the latest version and retry."
        : `Save failed (HTTP ${response?.status ?? "no response"}).`,
    );
  const next = response.headers.get("ETag");
  if (!next) throw new Error("Save response has no version.");
  return next;
}

export function usePanelFileAccess() {
  const store = useHassStore();
  return useMemo(
    () => ({
      async save(folder: URL, file: string, text: string, version: string) {
        const response = await store.get()?.fetchWithAuth?.(authPath(dataUrl(folder.href, file)), {
          method: "PUT",
          headers: { "Content-Type": "application/json", "If-Match": version },
          body: text,
        });
        return savedVersion(response);
      },
      /** Save a document with its assets; version undefined means the document does not exist yet. */
      async saveSection(folder: URL, files: Readonly<Record<string, Blob>>, version?: string) {
        const body = new FormData();
        for (const [name, blob] of Object.entries(files)) body.append(name, blob, name);
        const url = new URL(folder.href.replace(/\/$/, ""));
        const response = await store.get()?.fetchWithAuth?.(authPath(url), {
          method: "PUT",
          headers: version === undefined ? { "If-None-Match": "*" } : { "If-Match": version },
          body,
        });
        return savedVersion(response);
      },
      /** The saved configuration as a zip laid out like the desired directory; one section, or all. */
      async exportPackage(section?: string) {
        const query = section ? `?${new URLSearchParams({ section })}` : "";
        const response = await store.get()?.fetchWithAuth?.(`/api/ha_panel/export${query}`);
        if (!response?.ok)
          throw new Error(`Export failed (HTTP ${response?.status ?? "no response"}).`);
        return response.blob();
      },
      async configurationStatus() {
        const response = await store.get()?.fetchWithAuth?.("/api/ha_panel/configuration-status");
        if (!response?.ok) throw new Error("Could not load configuration status.");
        return (await response.json()) as Record<
          string,
          { status: "consistent" | "modified" | "conflict"; conflicts: string[]; error?: string }
        >;
      },
      async conflict(section: string, version: string, resolve = false) {
        const path = `/api/ha_panel/conflicts/${encodeURIComponent(section)}/${encodeURIComponent(version)}`;
        const response = await store
          .get()
          ?.fetchWithAuth?.(path, { method: resolve ? "DELETE" : "GET" });
        if (!response?.ok) throw new Error("Could not access conflict version.");
        return response.blob();
      },
      async read(url: URL) {
        const response = await store.get()?.fetchWithAuth?.(authPath(url), { cache: "no-cache" });
        if (!response?.ok) throw new Error("Could not load image.");
        return response.blob();
      },
    }),
    [store],
  );
}

export function usePanelImage(url: URL, refreshed: object) {
  const access = usePanelFileAccess();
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
      .catch(() => {
        if (active) setResult({ source, refreshed });
      });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [access, source, refreshed]);
  return result?.source === source && result.refreshed === refreshed ? result : undefined;
}
