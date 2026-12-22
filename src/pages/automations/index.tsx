import { useMemo, useState } from "react";
import type { RegistryKind } from "../../core/registry";
import type { Subpage } from "../../core/subpage";
import { useEntityPolicy } from "../../data/use-entity-policy";
import { useRegistries } from "../../data/use-registries";
import { automationsPath } from "../../ha/automations";
import { useAutomations } from "../../ha/home";
import { ariaSort, SortButton } from "../../theme/SortButton";
import { type SortState, sortBy } from "../../theme/sort";
import text from "./en.json";
import { type AutomationRow, automationRows, type Column, columns, sortValue } from "./model";

const requiredRegistries: readonly RegistryKind[] = ["entities", "devices", "areas", "labels"];
const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

function Row({ row }: { row: AutomationRow }) {
  return (
    <tr className="border-t border-divider">
      <th scope="row" className="p-2 font-medium">
        <a className="wrap-anywhere text-accent hover:underline" href={row.href}>
          {row.name}
        </a>
      </th>
      <td className="p-2">{text[row.status]}</td>
      <td className="p-2 tabular-nums">
        {row.lastTriggered === undefined ? (
          text.unknown
        ) : row.lastTriggered === null ? (
          text.never
        ) : (
          <time dateTime={new Date(row.lastTriggered).toISOString()}>
            {dateTime.format(row.lastTriggered)}
          </time>
        )}
      </td>
      <td className="p-2">{row.area ?? text.none}</td>
      <td className="p-2">{row.labels || text.none}</td>
    </tr>
  );
}

function AutomationTable({ rows }: { rows: readonly AutomationRow[] }) {
  const [sort, setSort] = useState<SortState<Column>>({ key: "name", direction: "ascending" });
  return (
    <div className="overflow-auto rounded-surface border border-divider bg-surface">
      <table className="w-full text-left text-control">
        <thead>
          <tr>
            {columns.map((column) => (
              <th className="p-2" key={column} scope="col" aria-sort={ariaSort(sort, column)}>
                <SortButton label={text[column]} column={column} sort={sort} onSort={setSort} />
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {sortBy(rows, sort, sortValue).map((row) => (
            <Row key={row.id} row={row} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Automations() {
  const registry = useRegistries(requiredRegistries);
  const { policy, loading, error } = useEntityPolicy();
  const automations = useAutomations();
  const rows = useMemo(
    () => automationRows(automations, registry.model, policy.visible),
    [automations, registry.model, policy],
  );
  const pending = registry.loading || loading;
  const failed = registry.error || error;
  return (
    <section className="min-h-0 min-w-0 flex-1 overflow-auto">
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-3">
        <h1 className="text-2xl font-semibold">{text.title}</h1>
        <a className="text-control text-accent hover:underline" href={automationsPath}>
          {text.openAll}
        </a>
      </div>
      {pending && <p role="status">{text.loading}</p>}
      {failed && <p role="alert">{text.error}</p>}
      {rows.length > 0 && <AutomationTable rows={rows} />}
      {!pending && !failed && !rows.length && (
        <p className="panel-card text-sm text-muted">{text.empty}</p>
      )}
    </section>
  );
}

export const automations: Subpage<never> = {
  id: "automations",
  title: text.title,
  adminOnly: true,
  standalone: true,
  Component: Automations,
};
