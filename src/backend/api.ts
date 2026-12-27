import type { Channel } from "../core/channel";
import { isRecord, optionalString, requiredString } from "../core/record";
import { fill } from "../core/text";
import { notConnected } from "../ha/channel";
import text from "./en.json";
import { dataUrl } from "./load";

/** Every path and message of the panel API; the backend's side is api.py, controls.py and distribution.py. */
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

/** What a declaration can name each of these devices by. */
export const askDeviceReferences = (channel: Channel, ids: readonly string[]) =>
  channel.ask({ type: "ha_panel/device_references", device_ids: ids });

/** Which of these entities the user can switch on and off now. */
export const askSwitchable = (channel: Channel, ids: readonly string[]) =>
  channel.ask({ type: "ha_panel/switchable", entity_ids: ids });
export const askSwitch = (channel: Channel, id: string, on: boolean) =>
  channel.ask({ type: "ha_panel/switch", entity_id: id, on });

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
      response.status === 412 ? text.changed : fill(text.saveFailed, { status: response.status }),
    );
  const next = response.headers.get("ETag");
  if (!next) throw new Error("Save response has no version.");
  return next;
}

const sectionStates = ["consistent", "modified", "conflict"] as const;

/** A copy the panel kept of settings that were replaced. */
export interface KeptCopy {
  version: string;
  /** In milliseconds since the epoch. */
  keptAt: number;
  reason: string;
  /** What the copy has that is another value now; missing when they cannot be compared. */
  differences?: { what: string; kept: string; now: string }[];
}

export interface SectionStatus {
  status: (typeof sectionStates)[number];
  conflicts: KeptCopy[];
  /** What the home has that an export does not have, one line per device. */
  notExported: string[];
  error?: string;
}

function decodeCopy(value: unknown): KeptCopy {
  if (!isRecord(value) || typeof value.keptAt !== "number")
    throw new Error("Invalid configuration status.");
  const { differences } = value;
  return {
    version: requiredString(value.version),
    keptAt: value.keptAt,
    reason: requiredString(value.reason),
    differences: Array.isArray(differences) ? differences.map(decodeDifference) : undefined,
  };
}

function decodeDifference(value: unknown) {
  if (!isRecord(value)) throw new Error("Invalid configuration status.");
  return {
    what: requiredString(value.what),
    kept: requiredString(value.kept),
    now: requiredString(value.now),
  };
}

export function decodeStatuses(value: unknown): Record<string, SectionStatus> {
  if (!isRecord(value)) throw new Error("Invalid configuration status.");
  return Object.fromEntries(
    Object.entries(value).map(([section, state]) => {
      const status = isRecord(state) && sectionStates.find((known) => known === state.status);
      if (!status || !Array.isArray(state.conflicts))
        throw new Error("Invalid configuration status.");
      const conflicts = state.conflicts.map(decodeCopy);
      const notExported = Array.isArray(state.notExported)
        ? state.notExported.map(requiredString)
        : [];
      return [section, { status, conflicts, notExported, error: optionalString(state.error) }];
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
      const failure = (status: number) => fill(text.exportFailed, { status });
      return (await read(`${base}/export${query}`, failure)).blob();
    },
    async configurationStatus(): Promise<Record<string, SectionStatus>> {
      const failure = () => text.statusFailed;
      return decodeStatuses(await (await read(`${base}/configuration-status`, failure)).json());
    },
    async conflict(section: string, version: string, resolve = false) {
      const path = `${base}/conflicts/${encodeURIComponent(section)}/${encodeURIComponent(version)}`;
      const response = await request(path, { method: resolve ? "DELETE" : "GET" });
      if (!response.ok) {
        const reason = (await response.text()) || `HTTP ${response.status}`;
        throw new Error(fill(text.conflictFailed, { reason }));
      }
      return response.blob();
    },
    async read(url: URL) {
      const failure = () => text.imageFailed;
      return (await read(authPath(url), failure, { cache: "no-cache" })).blob();
    },
  };
}
