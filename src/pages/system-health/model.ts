import type { HassEntityState, HassEntityStates } from "home-assistant-js-websocket";
import { entityName, timeState, updateState } from "../../binding/state";
import type { RegistryModel } from "../../data/registry-model";
import type { RepairIssue, Translations } from "../../data/system-health";
import type { SystemHealthSources } from "../../data/use-system-health";
import text from "./en.json";

/** One thing to look at, and HA's own page for it. The panel never acts on one. */
export interface HealthItem {
  id: string;
  title: string;
  detail: string;
  time?: number;
  href: string;
}

const paths = {
  repairs: "/config/repairs",
  integrations: "/config/integrations/dashboard",
  updates: "/config/updates",
  backup: "/config/backup",
  logs: "/config/logs",
};

export const backupPath = paths.backup;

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

export function repairItems(
  issues: readonly RepairIssue[],
  titles: Translations,
  texts: Translations,
): HealthItem[] {
  return issues
    .filter(({ ignored }) => !ignored)
    .sort((a, b) => severityRank(a) - severityRank(b))
    .map((issue) => ({
      id: `repair/${issue.domain}/${issue.id}`,
      title: issueTitle(issue, texts),
      detail: `${text.repair} · ${integrationName(issue.subject, titles)}`,
      href: paths.repairs,
    }));
}

/** The states HA documents as failed; others are running, stopped or on their way. */
const failures: Readonly<Record<string, string>> = {
  setup_error: text.setupError,
  setup_retry: text.setupRetry,
  migration_error: text.migrationError,
  failed_unload: text.failedUnload,
};

/**
 * Failed integrations. One that waits for a new sign-in is left out: HA raises a repair for it,
 * and that is the one thing to act on.
 */
export function integrationItems(
  { entries, flows }: Pick<SystemHealthSources, "entries" | "flows">,
  titles: Translations,
): HealthItem[] {
  const signIns = new Set(
    flows.filter(({ source }) => source === "reauth").map(({ entryId }) => entryId),
  );
  return entries
    .filter(
      ({ id, state, disabled }) => !disabled && Object.hasOwn(failures, state) && !signIns.has(id),
    )
    .map(({ id, domain, title, state, reason }) => ({
      id: `entry/${id}`,
      title,
      detail: [integrationName(domain, titles), failures[state], reason]
        .filter(Boolean)
        .join(" · "),
      href: integrationPath(domain),
    }));
}

/** Flows HA or a user started for another purpose than offering something new. */
const otherSources = ["user", "reconfigure", "reauth", "import", "system", "ignore"];

export function discoveredItems(
  flows: SystemHealthSources["flows"],
  titles: Translations,
): HealthItem[] {
  return flows
    .filter(({ source }) => !otherSources.includes(source))
    .map(({ id, domain, name }) => {
      const integration = integrationName(domain, titles);
      return {
        id: `flow/${id}`,
        title: name ?? integration,
        detail: integration,
        href: paths.integrations,
      };
    })
    .sort((a, b) => a.title.localeCompare(b.title));
}

/** The fixed IDs of the HA notifications that report a problem no other source here has. */
const problemNotifications: Readonly<Record<string, string>> = {
  "http-login": text.loginFailed,
  "ip-ban": text.addressBanned,
  // Integrations set up from YAML have no config entry that could show the failure.
  invalid_config: text.invalidConfig,
};

/**
 * HA writes notifications in Markdown; the item itself is the link, so link texts stay, except
 * for links in brackets, which are only an action.
 */
function plainText(markdown: string) {
  return markdown.replace(/ \(\[[^\]]*\]\([^)]*\)\)/g, "").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1");
}

export function notificationItems(
  notifications: SystemHealthSources["notifications"],
): HealthItem[] {
  return notifications
    .filter(({ id }) => Object.hasOwn(problemNotifications, id))
    .map(({ id, message, createdAt }) => {
      const time = Date.parse(createdAt);
      return {
        id: `notification/${id}`,
        title: problemNotifications[id],
        detail: plainText(message),
        time: Number.isFinite(time) ? time : undefined,
        href: paths.logs,
      };
    });
}

export function updateItems(
  states: HassEntityStates,
  visible: (id: string) => boolean,
): HealthItem[] {
  return Object.keys(states)
    .flatMap((id) => {
      const update = updateState(states[id]);
      if (!update || !visible(id)) return [];
      return [
        {
          id,
          title: update.title ?? entityName(id, states[id]),
          detail: `${update.installed ?? text.unknown} → ${update.latest ?? text.unknown}`,
          href: paths.updates,
        },
      ];
    })
    .sort((a, b) => a.title.localeCompare(b.title));
}

/** HA's backup entities, by the unique IDs its Backup integration gives them. */
const backupKeys = [
  "last_successful_automatic_backup",
  "last_attempted_automatic_backup",
  "next_scheduled_automatic_backup",
] as const;

export function backupEntityIds(registry: RegistryModel) {
  const ids = new Map(
    registry.entityIds().flatMap((id) => {
      const entry = registry.entity(id);
      return entry?.platform === "backup" && entry.uniqueId ? [[entry.uniqueId, id]] : [];
    }),
  );
  return backupKeys.map((key) => ids.get(key) ?? "");
}

/**
 * Reads the entities of `backupEntityIds`, in its order; undefined when HA has none of them.
 * HA raises a repair for a failed backup, so failure is not decided a second time here.
 */
export function backupStatus(states: readonly (HassEntityState | undefined)[]) {
  if (!states.some(Boolean)) return undefined;
  const [lastSuccess, lastAttempt, next] = states.map(timeState);
  return { lastSuccess, lastAttempt, next };
}

export type BackupStatus = ReturnType<typeof backupStatus>;
