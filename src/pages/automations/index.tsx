import { useMemo } from "react";
import { useSwitches } from "../../backend/use-switches";
import type { RegistryKind } from "../../core/registry";
import type { Subpage } from "../../core/subpage";
import { useEntityPolicy } from "../../data/use-entity-policy";
import { useRegistries } from "../../data/use-registries";
import { automationsPath, useAutomationDescriptions } from "../../ha/automations";
import { useAutomations } from "../../ha/home";
import { DateTime } from "../../theme/DateTime";
import { PageScroll } from "../../theme/PageScroll";
import { ariaSort, SortButton } from "../../theme/SortButton";
import { Switch } from "../../theme/Switch";
import { sortBy, useSort } from "../../theme/sort";
import text from "./en.json";
import { type AutomationRow, automationRows, type Column, columns, sortValue } from "./model";

type SwitchAutomation = (id: string, on: boolean) => Promise<void>;

const requiredRegistries: readonly RegistryKind[] = ["entities", "devices", "areas", "labels"];

/** The same list until an automation comes or goes: a new state brings new rows. */
function useIds(rows: readonly AutomationRow[]) {
  const key = rows.map(({ id }) => id).join();
  return useMemo(() => (key ? key.split(",") : []), [key]);
}

function Row({
  row,
  description,
  onSwitch,
}: {
  row: AutomationRow;
  description?: string;
  onSwitch?: SwitchAutomation;
}) {
  return (
    <tr className="border-t border-divider">
      <td className="w-0 p-2">
        {onSwitch && row.status !== "broken" && (
          <Switch
            name={row.name}
            on={row.status === "enabled"}
            onSwitch={(on) => onSwitch(row.id, on)}
          />
        )}
      </td>
      <th scope="row" className="min-w-44 p-2 font-medium">
        <a className="wrap-anywhere text-accent hover:underline" href={row.href}>
          {row.name}
        </a>
        {description && (
          <p className="mt-0.5 max-w-prose whitespace-pre-line wrap-anywhere font-normal text-muted">
            {description}
          </p>
        )}
      </th>
      <td className="p-2">
        <span className={row.status === "broken" ? "alert-chip" : undefined}>
          {text[row.status]}
        </span>
      </td>
      <td className="p-2 tabular-nums">
        {row.lastTriggered === undefined ? (
          text.unknown
        ) : row.lastTriggered === null ? (
          text.never
        ) : (
          <DateTime value={row.lastTriggered} />
        )}
      </td>
      <td className="p-2">{row.area ?? text.none}</td>
      <td className="p-2">{row.labels || text.none}</td>
    </tr>
  );
}

function AutomationTable({
  rows,
  descriptions,
}: {
  rows: readonly AutomationRow[];
  descriptions?: ReadonlyMap<string, string | undefined>;
}) {
  const ids = useIds(rows);
  const present = rows.filter(({ status }) => status !== "broken").map(({ id }) => id);
  const { switchable, onSwitch } = useSwitches(ids, present.join());
  const [sort, setSort] = useSort<Column>("automations", columns);
  return (
    <div className="overflow-auto rounded-surface border border-divider bg-surface">
      <table className="w-full text-left text-control">
        <thead>
          <tr>
            <th className="p-2 font-semibold whitespace-nowrap text-muted" scope="col">
              {text.switch}
            </th>
            {columns.map((column) => (
              <th className="p-2" key={column} scope="col" aria-sort={ariaSort(sort, column)}>
                <SortButton label={text[column]} column={column} sort={sort} onSort={setSort} />
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {sortBy(rows, sort, sortValue).map((row) => (
            <Row
              key={row.id}
              row={row}
              description={descriptions?.get(row.id)}
              onSwitch={switchable.includes(row.id) ? onSwitch : undefined}
            />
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
  const descriptions = useAutomationDescriptions(useIds(rows));
  const pending = registry.loading || loading;
  const failed = registry.error || error || descriptions.status === "error";
  return (
    <PageScroll page="automations">
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-3">
        <h1 className="text-2xl font-semibold">{text.title}</h1>
        <a className="text-control text-accent hover:underline" href={automationsPath}>
          {text.openAll}
        </a>
      </div>
      {pending && <p role="status">{text.loading}</p>}
      {failed && <p role="alert">{text.error}</p>}
      {rows.length > 0 && (
        <AutomationTable
          rows={rows}
          descriptions={descriptions.status === "ready" ? descriptions.entries : undefined}
        />
      )}
      {!pending && !failed && !rows.length && (
        <p className="panel-card text-sm text-muted">{text.empty}</p>
      )}
    </PageScroll>
  );
}

export const automations: Subpage<never> = {
  id: "automations",
  title: text.title,
  adminOnly: true,
  standalone: true,
  Component: Automations,
};
