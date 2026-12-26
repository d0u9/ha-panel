import { type ReactNode, useId } from "react";
import type { BackupTimes } from "../../core/health";
import type { Subpage } from "../../core/subpage";
import { useEntityPolicy } from "../../data/use-entity-policy";
import { useHealth } from "../../ha/health";
import { DateTime } from "../../theme/DateTime";
import { Facts } from "../../theme/Facts";
import { PageScroll } from "../../theme/PageScroll";
import text from "./en.json";
import { discoveredItems, type HealthItem, problemItem, updateItems } from "./model";

function Section({
  title,
  count,
  urgent = false,
  children,
}: {
  title: string;
  count?: number;
  /** Whether anything listed waits for the user. */
  urgent?: boolean;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section
      className="panel-card"
      data-alert={(urgent && !!count) || undefined}
      aria-labelledby={id}
    >
      <h2 id={id} className="mb-2 flex items-baseline gap-2 text-base font-semibold">
        {count ? <span className={urgent ? "alert-count" : "tabular-nums"}>{count}</span> : null}
        {title}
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
  return <DateTime value={value} />;
}

function Backup({ backup }: { backup: BackupTimes }) {
  return (
    <div className="grid gap-2">
      <Facts
        facts={{
          [text.lastSuccess]: <Time value={backup.lastSuccess} empty={text.never} />,
          [text.lastAttempt]: <Time value={backup.lastAttempt} empty={text.never} />,
          [text.next]: <Time value={backup.next} empty={text.notScheduled} />,
        }}
      />
      <a className="text-sm text-accent hover:underline" href={backup.href}>
        {text.openBackup}
      </a>
    </div>
  );
}

function useHealthItems() {
  const { policy, loading, error } = useEntityPolicy();
  const health = useHealth();
  return {
    pending: loading || health.loading,
    failed: error || health.error,
    failures: [
      ...(error ? [text.sources.policy] : []),
      ...health.failures.map(({ source, message }) => `${text.sources[source]}: ${message}`),
    ],
    backup: health.backup,
    attention: health.problems.map(problemItem),
    updates: updateItems(health.updates, policy.visible),
    discovered: discoveredItems(health.discovered),
  };
}

function SystemHealth() {
  const { pending, failed, failures, backup, attention, updates, discovered } = useHealthItems();
  // An empty list proves nothing until every source has answered.
  const settled = !pending && !failed;
  return (
    <PageScroll page="system-health">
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
        <Section title={text.attention} count={attention.length} urgent>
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
    </PageScroll>
  );
}

export const systemHealth: Subpage<never> = {
  id: "system-health",
  title: text.title,
  adminOnly: true,
  standalone: true,
  Component: SystemHealth,
};
