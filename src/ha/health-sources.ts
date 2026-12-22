import { type Connection, getCollection } from "home-assistant-js-websocket";
import { isRecord, optionalString, records, requiredString } from "../core/record";
import { errorMessage } from "./error";
import { type CollectionResult, listCollection } from "./list";

export interface ConfigEntry {
  id: string;
  domain: string;
  title: string;
  state: string;
  reason?: string;
  disabled: boolean;
}

export interface ConfigFlow {
  id: string;
  domain: string;
  source: string;
  /** The configured integration the flow is for, when it is not a new one. */
  entryId?: string;
  name?: string;
}

export interface RepairIssue {
  id: string;
  domain: string;
  /** The integration the issue is about, which may differ from the one reporting it. */
  subject: string;
  translationKey: string;
  placeholders: Readonly<Record<string, string>>;
  severity: string;
  ignored: boolean;
}

export interface HaNotification {
  id: string;
  message: string;
  createdAt: string;
}

/** HA's own backend texts, by their full key. */
export type Translations = Readonly<Record<string, string>>;

type Row = Record<string, unknown>;

function record(value: unknown): Row {
  if (!isRecord(value)) throw new Error("Invalid record.");
  return value;
}

function strings(value: unknown): Record<string, string> {
  if (value === null || value === undefined) return {};
  return Object.fromEntries(
    Object.entries(record(value)).flatMap(([key, text]) =>
      typeof text === "string" || typeof text === "number" ? [[key, String(text)]] : [],
    ),
  );
}

/** One change to a keyed stream; `reset` starts again from HA's full current list. */
interface Update<T> {
  reset: boolean;
  set: readonly T[];
  remove: readonly string[];
}

/** Items HA sends in full on subscribing, which it does again after a reconnect, then as changes. */
function streamCollection<T extends { id: string }>(
  connection: Connection,
  command: string,
  decode: (message: unknown) => Update<T>,
) {
  return getCollection<CollectionResult<readonly T[]>>(
    connection,
    `_haPanel/${command}`,
    undefined,
    async (conn, store) => {
      // Unknown until a full list arrives, and again after a message that cannot be read:
      // changes alone would present an incomplete list as the whole one.
      let items: Map<string, T> | undefined;
      const receive = (message: unknown) => {
        try {
          const update = decode(message);
          if (update.reset) items = new Map();
          if (!items) return;
          for (const id of update.remove) items.delete(id);
          for (const item of update.set) items.set(item.id, item);
          store.setState({ status: "ready", entries: Array.from(items.values()) }, true);
        } catch (error) {
          items = undefined;
          store.setState({ status: "error", message: errorMessage(error) }, true);
        }
      };
      try {
        return await conn.subscribeMessage<unknown>(receive, { type: command });
      } catch (error) {
        store.setState({ status: "error", message: errorMessage(error) }, true);
        return () => {};
      }
    },
  );
}

/** HA marks each item of its current list with a null type, and a change with its kind. */
function decodeChanges<T>(message: unknown, id: (row: Row) => string, item: (row: Row) => T) {
  const changes = records(message, (row) => row);
  return {
    reset: changes.every(({ type }) => type === null),
    set: changes.filter(({ type }) => type !== "removed").map(item),
    remove: changes.filter(({ type }) => type === "removed").map(id),
  };
}

function configEntry(change: Row): ConfigEntry {
  const row = record(change.entry);
  return {
    id: requiredString(row.entry_id),
    domain: requiredString(row.domain),
    title: optionalString(row.title) ?? requiredString(row.domain),
    state: requiredString(row.state),
    reason: optionalString(row.reason),
    disabled: optionalString(row.disabled_by) !== undefined,
  };
}

function configFlow(change: Row): ConfigFlow {
  const row = record(change.flow);
  const context = record(row.context);
  return {
    id: requiredString(change.flow_id),
    domain: requiredString(row.handler),
    source: requiredString(context.source),
    entryId: optionalString(context.entry_id),
    name: strings(context.title_placeholders).name || undefined,
  };
}

export const decodeConfigEntries = (message: unknown) =>
  decodeChanges(message, (row) => requiredString(record(row.entry).entry_id), configEntry);

export const decodeConfigFlows = (message: unknown) =>
  decodeChanges(message, (row) => requiredString(row.flow_id), configFlow);

export function decodeNotifications(message: unknown): Update<HaNotification> {
  const { type, notifications } = record(message);
  const rows = Object.values(record(notifications)).map(record);
  const removed = type === "removed";
  return {
    reset: type === "current",
    set: removed
      ? []
      : rows.map((row) => ({
          id: requiredString(row.notification_id),
          message: optionalString(row.message) ?? "",
          createdAt: requiredString(row.created_at),
        })),
    remove: removed ? rows.map((row) => requiredString(row.notification_id)) : [],
  };
}

export function decodeRepairs(data: unknown): readonly RepairIssue[] {
  return records(record(data).issues, (row) => ({
    id: requiredString(row.issue_id),
    domain: requiredString(row.domain),
    subject: optionalString(row.issue_domain) ?? requiredString(row.domain),
    translationKey: optionalString(row.translation_key) ?? requiredString(row.issue_id),
    placeholders: strings(row.translation_placeholders),
    severity: requiredString(row.severity),
    ignored: row.ignored === true,
  }));
}

export const configEntryCollection = (connection: Connection) =>
  streamCollection(connection, "config_entries/subscribe", decodeConfigEntries);

export const configFlowCollection = (connection: Connection) =>
  streamCollection(connection, "config_entries/flow/subscribe", decodeConfigFlows);

export const notificationCollection = (connection: Connection) =>
  streamCollection(connection, "persistent_notification/subscribe", decodeNotifications);

export const repairsCollection = (connection: Connection) =>
  listCollection(connection, "_haPanel/repairs", {
    command: "repairs/list_issues",
    event: "repairs_issue_registry_updated",
    decode: decodeRepairs,
  });

/** The panel's own texts are English, so HA's are asked for in English too. */
const language = "en";

export function translationCollection(
  connection: Connection,
  category: "title" | "issues",
  domains: readonly string[],
) {
  return getCollection<CollectionResult<Translations>>(
    connection,
    `_haPanel/translations/${category}/${domains.join()}`,
    async (conn) => {
      try {
        const reply = await conn.sendMessagePromise({
          type: "frontend/get_translations",
          language,
          category,
          integration: domains,
        });
        return { status: "ready", entries: strings(record(reply).resources) };
      } catch (error) {
        return { status: "error", message: errorMessage(error) };
      }
    },
  );
}
