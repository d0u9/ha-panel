import { type ReactNode, useId, useMemo } from "react";
import type { Subpage } from "../../core/subpage";
import { useDomainStates, useEntities } from "../../data/hass-hooks";
import { useEntityPolicy } from "../../data/use-entity-policy";
import { useSystemHealth } from "../../data/use-system-health";
import text from "./en.json";
import {
  type BackupStatus,
  backupEntityIds,
  backupPath,
  backupStatus,
  discoveredItems,
  type HealthItem,
  integrationItems,
  notificationItems,
  repairItems,
  updateItems,
} from "./model";

const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

function Section({
  title,
  count,
  children,
}: {
  title: string;
  count?: number;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section className="panel-card" aria-labelledby={id}>
      <h2 id={id} className="mb-2 text-base font-semibold">
        {title}
        {count ? ` (${count})` : null}
      </h2>
      {children}
    </section>
  );
}

function Items({ items, empty }: { items: readonly HealthItem[]; empty?: string }) {
  if (!items.length) return empty ? <p className="text-sm text-muted">{empty}</p> : null;
  return (
    <ul>
      {items.map((item) => (
        <li key={item.id} className="border-t border-divider py-2 first:border-t-0">
          <a className="wrap-anywhere text-control text-accent hover:underline" href={item.href}>
            {item.title}
          </a>
          <p className="whitespace-pre-line wrap-anywhere text-sm text-muted">{item.detail}</p>
          {item.time !== undefined && (
            <p className="text-sm text-muted tabular-nums">
              <Time value={item.time} empty="" />
            </p>
          )}
        </li>
      ))}
    </ul>
  );
}

function Time({ value, empty }: { value?: number | null; empty: string }) {
  if (value === undefined) return text.unknown;
  if (value === null) return empty;
  return <time dateTime={new Date(value).toISOString()}>{dateTime.format(value)}</time>;
}

function Backup({ backup }: { backup: NonNullable<BackupStatus> }) {
  const facts = [
    { label: text.lastSuccess, value: backup.lastSuccess, empty: text.never },
    { label: text.lastAttempt, value: backup.lastAttempt, empty: text.never },
    { label: text.next, value: backup.next, empty: text.notScheduled },
  ];
  return (
    <>
      <dl className="mb-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm tabular-nums">
        {facts.map(({ label, value, empty }) => (
          <div key={label} className="contents">
            <dt className="text-muted">{label}</dt>
            <dd>
              <Time value={value} empty={empty} />
            </dd>
          </div>
        ))}
      </dl>
      <a className="text-sm text-accent hover:underline" href={backupPath}>
        {text.openBackup}
      </a>
    </>
  );
}

function useHealth() {
  const { policy, registry, loading, error } = useEntityPolicy();
  const { sources, titles, texts, ...health } = useSystemHealth();
  const backupIds = useMemo(() => backupEntityIds(registry), [registry]);
  const backup = backupStatus(useEntities(backupIds));
  return {
    pending: loading || health.loading,
    failed: error || health.error,
    failures: [
      ...(error ? [text.sources.policy] : []),
      ...health.failures.map(({ source, message }) => `${text.sources[source]}: ${message}`),
    ],
    backup,
    attention: [
      ...repairItems(sources.issues, titles, texts),
      ...integrationItems(sources, titles),
      ...notificationItems(sources.notifications),
    ],
    updates: updateItems(useDomainStates("update"), policy.visible),
    discovered: discoveredItems(sources.flows, titles),
  };
}

function SystemHealth() {
  const { pending, failed, failures, backup, attention, updates, discovered } = useHealth();
  // An empty list proves nothing until every source has answered.
  const settled = !pending && !failed;
  return (
    <section className="min-h-0 min-w-0 flex-1 overflow-auto">
      <h1 className="mb-4 text-2xl font-semibold">{text.title}</h1>
      {pending && <p role="status">{text.loading}</p>}
      {failures.length > 0 && (
        <div role="alert" className="mb-4">
          <p>{text.error}</p>
          <ul className="wrap-anywhere text-sm">
            {failures.map((failure) => (
              <li key={failure}>{failure}</li>
            ))}
          </ul>
        </div>
      )}
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Section title={text.attention} count={attention.length}>
          <Items items={attention} empty={settled ? text.allGood : undefined} />
        </Section>
        <Section title={text.updates} count={updates.length}>
          <Items items={updates} empty={settled ? text.noUpdates : undefined} />
        </Section>
        <Section title={text.discovered} count={discovered.length}>
          <Items items={discovered} empty={settled ? text.noDiscovered : undefined} />
        </Section>
        <Section title={text.backup}>
          {backup ? (
            <Backup backup={backup} />
          ) : (
            settled && <p className="text-sm text-muted">{text.noBackup}</p>
          )}
        </Section>
      </div>
    </section>
  );
}

export const systemHealth: Subpage<never> = {
  id: "system-health",
  title: text.title,
  adminOnly: true,
  standalone: true,
  Component: SystemHealth,
};
