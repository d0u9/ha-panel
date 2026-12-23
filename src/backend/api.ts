import type { Channel } from "../core/channel";
import { isRecord, optionalString, requiredString } from "../core/record";
import { notConnected } from "../ha/channel";
import text from "./en.json";
import { dataUrl } from "./load";

/** Every path and message of the panel API; the backend's side is api.py and distribution.py. */
const base = "/api/ha_panel";

export function pageFolder(section: string) {
  return `${base}/${section}/`;
}

/** Hear which section changed after each save. */
export function listenForSaves(channel: Channel, receive: (section: unknown) => void) {
  return channel.listen({ type: "ha_panel/subscribe" }, (content) =>
    receive(isRecord(content) ? content.section : undefined),
  );
}

export function listenToPolicyStatus(channel: Channel, receive: (status: unknown) => void) {
  return channel.listen({ type: "ha_panel/entity_policy_status" }, receive);
}

export const askCatalog = (channel: Channel) =>
  channel.ask({ type: "ha_panel/distribution_schema" });
export const askPublication = (channel: Channel) =>
  channel.ask({ type: "ha_panel/distribution_status" });
export const askValidation = (channel: Channel, block: unknown) =>
  channel.ask({ type: "ha_panel/distribution_validate", block });

/** Requests carry the session only to the origin that serves the panel. */
export function authPath(url: URL) {
  if (url.origin !== location.origin)
    throw new Error("Panel data must use the Home Assistant origin.");
  return url.pathname + url.search;
}

export function channelFetch(channel: Channel): typeof fetch {
  return async (input, init) =>
    channel.request(authPath(new URL(String(input), location.origin)), init);
}

function savedVersion(response: Response) {
  if (!response.ok)
    throw new Error(
      response.status === 412
        ? text.changed
        : text.saveFailed.replace("{status}", String(response.status)),
    );
  const next = response.headers.get("ETag");
  if (!next) throw new Error("Save response has no version.");
  return next;
}

const sectionStates = ["consistent", "modified", "conflict"] as const;

export interface SectionStatus {
  status: (typeof sectionStates)[number];
  conflicts: string[];
  error?: string;
}

export function decodeStatuses(value: unknown): Record<string, SectionStatus> {
  if (!isRecord(value)) throw new Error("Invalid configuration status.");
  return Object.fromEntries(
    Object.entries(value).map(([section, state]) => {
      const status = isRecord(state) && sectionStates.find((known) => known === state.status);
      if (!status || !Array.isArray(state.conflicts))
        throw new Error("Invalid configuration status.");
      const conflicts = state.conflicts.map(requiredString);
      return [section, { status, conflicts, error: optionalString(state.error) }];
    }),
  );
}

/** Read and save panel files. Repeating a save or a conflict resolution is safe. */
export function panelFiles(channel: Channel | undefined) {
  async function request(path: string, init?: RequestInit) {
    if (!channel) throw new Error(notConnected);
    return channel.request(path, init);
  }
  async function read(path: string, failure: (status: number) => string, init?: RequestInit) {
    const response = await request(path, init);
    if (!response.ok) throw new Error(failure(response.status));
    return response;
  }
  return {
    async save(folder: URL, file: string, content: string, version: string) {
      return savedVersion(
        await request(authPath(dataUrl(folder.href, file)), {
          method: "PUT",
          headers: { "Content-Type": "application/json", "If-Match": version },
          body: content,
        }),
      );
    },
    /** Save a document with its assets; version undefined means the document does not exist yet. */
    async saveSection(folder: URL, files: Readonly<Record<string, Blob>>, version?: string) {
      const body = new FormData();
      for (const [name, blob] of Object.entries(files)) body.append(name, blob, name);
      return savedVersion(
        await request(authPath(new URL(folder.href.replace(/\/$/, ""))), {
          method: "PUT",
          headers: version === undefined ? { "If-None-Match": "*" } : { "If-Match": version },
          body,
        }),
      );
    },
    /** The saved configuration as a zip laid out like the desired directory; one section, or all. */
    async exportPackage(section?: string) {
      const query = section ? `?${new URLSearchParams({ section })}` : "";
      const failure = (status: number) => text.exportFailed.replace("{status}", String(status));
      return (await read(`${base}/export${query}`, failure)).blob();
    },
    async configurationStatus(): Promise<Record<string, SectionStatus>> {
      const failure = () => text.statusFailed;
      return decodeStatuses(await (await read(`${base}/configuration-status`, failure)).json());
    },
    async conflict(section: string, version: string, resolve = false) {
      const path = `${base}/conflicts/${encodeURIComponent(section)}/${encodeURIComponent(version)}`;
      const failure = () => text.conflictFailed;
      return (await read(path, failure, { method: resolve ? "DELETE" : "GET" })).blob();
    },
    async read(url: URL) {
      const failure = () => text.imageFailed;
      return (await read(authPath(url), failure, { cache: "no-cache" })).blob();
    },
  };
}
