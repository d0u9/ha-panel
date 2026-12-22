import type { Connection, HassEntityState, HassEntityStates } from "home-assistant-js-websocket";
import { useMemo, useState } from "react";
import type {
  BackupTimes,
  Discovery,
  Health,
  HealthSource,
  Problem,
  ProblemKind,
  Update,
} from "../core/health";
import type { EntityRegistryEntry } from "../core/registry";
import { timeState, toEntity, updateState } from "./entity";
import {
  type ConfigEntry,
  type ConfigFlow,
  configEntryCollection,
  configFlowCollection,
  type HaNotification,
  notificationCollection,
  type RepairIssue,
  repairsCollection,
  type Translations,
  translationCollection,
} from "./health-sources";
import { useDomainStates, useStates } from "./home";
import { useRegistryEntries } from "./registries";
import { useCollection } from "./use-collection";

const paths = {
  repairs: "/config/repairs",
  integrations: "/config/integrations/dashboard",
  updates: "/config/updates",
  backup: "/config/backup",
  logs: "/config/logs",
};

function integrationPath(domain: string) {
  return `/config/integrations/integration/${encodeURIComponent(domain)}`;
}

function integrationName(domain: string, titles: Translations) {
  return titles[`component.${domain}.title`] ?? domain;
}

function issueTitle(issue: RepairIssue, texts: Translations) {
  const template = texts[`component.${issue.domain}.issues.${issue.translationKey}.title`];
  return template
    ? template.replace(/\{(\w+)\}/g, (all, name: string) => issue.placeholders[name] ?? all)
    : issue.id;
}

const severities = ["critical", "error", "warning"];

function severityRank({ severity }: RepairIssue) {
  const rank = severities.indexOf(severity);
  return rank < 0 ? severities.length : rank;
}

/** Repairs to act on, most severe first. */
export function repairProblems(
  issues: readonly RepairIssue[],
  titles: Translations,
  texts: Translations,
): Problem[] {
  return issues
    .filter(({ ignored }) => !ignored)
    .sort((a, b) => severityRank(a) - severityRank(b))
    .map((issue) => ({
      id: `repair/${issue.domain}/${issue.id}`,
      kind: "repair",
      title: issueTitle(issue, texts),
      integration: integrationName(issue.subject, titles),
      href: paths.repairs,
    }));
}

/** The states HA documents as failed; others are running, stopped or on their way. */
const failures: Readonly<Record<string, ProblemKind>> = {
  setup_error: "setupError",
  setup_retry: "setupRetry",
  migration_error: "migrationError",
  failed_unload: "failedUnload",
};

/**
 * Failed integrations. One that waits for a new sign-in is left out: HA raises a repair for it,
 * and that is the one thing to act on.
 */
export function integrationProblems(
  entries: readonly ConfigEntry[],
  flows: readonly ConfigFlow[],
  titles: Translations,
): Problem[] {
  const signIns = new Set(
    flows.filter(({ source }) => source === "reauth").map(({ entryId }) => entryId),
  );
  return entries
    .filter(
      ({ id, state, disabled }) => !disabled && Object.hasOwn(failures, state) && !signIns.has(id),
    )
    .map(({ id, domain, title, state, reason }) => ({
      id: `entry/${id}`,
      kind: failures[state],
      title,
      integration: integrationName(domain, titles),
      detail: reason,
      href: integrationPath(domain),
    }));
}

/** Flows HA or a user started for another purpose than offering something new. */
const otherSources = ["user", "reconfigure", "reauth", "import", "system", "ignore"];

export function discoveries(flows: readonly ConfigFlow[], titles: Translations): Discovery[] {
  return flows
    .filter(({ source }) => !otherSources.includes(source))
    .map(({ id, domain, name }) => {
      const integration = integrationName(domain, titles);
      return { id: `flow/${id}`, name: name ?? integration, integration, href: paths.integrations };
    });
}

/** The fixed IDs of the HA notifications that report a problem no other source here has. */
const problemNotifications: Readonly<Record<string, ProblemKind>> = {
  "http-login": "loginFailed",
  "ip-ban": "addressBanned",
  // Integrations set up from YAML have no config entry that could show the failure.
  invalid_config: "invalidConfig",
};

/**
 * HA writes notifications in Markdown; the item itself is the link, so link texts stay, except
 * for links in brackets, which are only an action.
 */
function plainText(markdown: string) {
  return markdown.replace(/ \(\[[^\]]*\]\([^)]*\)\)/g, "").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1");
}

export function notificationProblems(notifications: readonly HaNotification[]): Problem[] {
  return notifications
    .filter(({ id }) => Object.hasOwn(problemNotifications, id))
    .map(({ id, message, createdAt }) => {
      const time = Date.parse(createdAt);
      return {
        id: `notification/${id}`,
        kind: problemNotifications[id],
        detail: plainText(message),
        time: Number.isFinite(time) ? time : undefined,
        href: paths.logs,
      };
    });
}

export function availableUpdates(states: HassEntityStates): Update[] {
  return Object.values(states).flatMap((state) => {
    const update = updateState(state);
    if (!update) return [];
    const { id, name } = toEntity(state);
    const { title, installed, latest } = update;
    return [{ id, name: title ?? name, installed, latest, href: paths.updates }];
  });
}

/** HA's backup entities, by the unique IDs its Backup integration gives them. */
const backupKeys = [
  "last_successful_automatic_backup",
  "last_attempted_automatic_backup",
  "next_scheduled_automatic_backup",
] as const;

export function backupEntityIds(entries: readonly EntityRegistryEntry[]) {
  const backup = entries.filter(({ platform }) => platform === "backup");
  return backupKeys.map((key) => backup.find(({ uniqueId }) => uniqueId === key)?.id ?? "");
}

/**
 * Reads the entities of `backupEntityIds`, in its order; undefined when HA has none of them.
 * HA raises a repair for a failed backup, so failure is not decided a second time here.
 */
export function backupTimes(
  states: readonly (HassEntityState | undefined)[],
): BackupTimes | undefined {
  if (!states.some(Boolean)) return undefined;
  const [lastSuccess, lastAttempt, next] = states.map(timeState);
  return { lastSuccess, lastAttempt, next, href: paths.backup };
}

function useBackup() {
  const registry = useRegistryEntries("entities");
  const ids = useMemo(
    () => backupEntityIds(registry.status === "ready" ? registry.entries : none),
    [registry],
  );
  return backupTimes(useStates(ids));
}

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
export function useHealth(): Health {
  const lists = {
    entries: useCollection(configEntryCollection),
    flows: useCollection(configFlowCollection),
    issues: useCollection(repairsCollection),
    notifications: useCollection(notificationCollection),
  };
  const entries = lists.entries.status === "ready" ? lists.entries.entries : none;
  const flows = lists.flows.status === "ready" ? lists.flows.entries : none;
  const issues = lists.issues.status === "ready" ? lists.issues.entries : none;
  const notifications = lists.notifications.status === "ready" ? lists.notifications.entries : none;
  const titles = useTranslations("title", [
    ...entries.map(({ domain }) => domain),
    ...flows.map(({ domain }) => domain),
    ...issues.map(({ subject }) => subject),
  ]);
  const texts = useTranslations(
    "issues",
    issues.map(({ domain }) => domain),
  );
  const statuses = Object.values(lists).map(({ status }) => status);
  const sources = { ...lists, titles: titles.result, texts: texts.result };
  return {
    problems: [
      ...repairProblems(issues, titles.texts, texts.texts),
      ...integrationProblems(entries, flows, titles.texts),
      ...notificationProblems(notifications),
    ],
    updates: availableUpdates(useDomainStates("update")),
    discovered: discoveries(flows, titles.texts),
    backup: useBackup(),
    loading: statuses.includes("loading"),
    error: statuses.includes("error"),
    failures: (Object.keys(sources) as HealthSource[]).flatMap((source) => {
      const result = sources[source];
      return result.status === "error" ? [{ source, message: result.message }] : [];
    }),
  };
}
