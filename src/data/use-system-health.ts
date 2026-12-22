import type { Connection } from "home-assistant-js-websocket";
import { useMemo, useState } from "react";
import {
  configEntryCollection,
  configFlowCollection,
  notificationCollection,
  repairsCollection,
  translationCollection,
} from "./collections/system-health";
import type { Translations } from "./system-health";
import { useCollection } from "./use-collection";

const none: readonly never[] = [];
const untranslated: Translations = {};

/**
 * HA's texts for these integrations; callers fall back to IDs while or if they do not load.
 * The last texts stay while a changed list loads, so names do not flicker.
 */
function useTranslations(category: "title" | "issues", domains: readonly string[]) {
  const key = Array.from(new Set(domains)).sort().join();
  const open = useMemo(
    () =>
      key
        ? (connection: Connection) => translationCollection(connection, category, key.split(","))
        : undefined,
    [category, key],
  );
  const result = useCollection(open);
  const [texts, setTexts] = useState(untranslated);
  if (result.status === "ready" && result.entries !== texts) setTexts(result.entries);
  return { texts, result };
}

/** What HA reports about itself. Every source loads and fails on its own. */
export function useSystemHealth() {
  const results = {
    entries: useCollection(configEntryCollection),
    flows: useCollection(configFlowCollection),
    issues: useCollection(repairsCollection),
    notifications: useCollection(notificationCollection),
  };
  const { entries, flows, issues, notifications } = results;
  const sources = {
    entries: entries.status === "ready" ? entries.entries : none,
    flows: flows.status === "ready" ? flows.entries : none,
    issues: issues.status === "ready" ? issues.entries : none,
    notifications: notifications.status === "ready" ? notifications.entries : none,
  };
  const titles = useTranslations("title", [
    ...sources.entries.map(({ domain }) => domain),
    ...sources.flows.map(({ domain }) => domain),
    ...sources.issues.map(({ subject }) => subject),
  ]);
  const texts = useTranslations(
    "issues",
    sources.issues.map(({ domain }) => domain),
  );
  const statuses = Object.values(results).map(({ status }) => status);
  const all = { ...results, titles: titles.result, texts: texts.result };
  return {
    sources,
    titles: titles.texts,
    texts: texts.texts,
    loading: statuses.includes("loading"),
    /** Whether a list is missing; without its texts one is still complete. */
    error: statuses.includes("error"),
    failures: (Object.keys(all) as (keyof typeof all)[]).flatMap((source) => {
      const result = all[source];
      return result.status === "error" ? [{ source, message: result.message }] : [];
    }),
  };
}

export type SystemHealthSources = ReturnType<typeof useSystemHealth>["sources"];
