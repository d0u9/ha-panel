import { Fragment } from "react";
import { type createEntityPolicy, referenceKey } from "../../data/entity-policy";
import type { RegistryModel } from "../../data/registry-model";
import type { EntityPolicyEditor } from "../../data/use-entity-policy";
import { useEntityPolicyStatus } from "../../data/use-entity-policy-status";
import { ariaSort, SortButton } from "../../theme/SortButton";
import type { SortState } from "../../theme/sort";
import { Row } from "./EntityRow";
import text from "./en.json";
import { type EntityRow, type Field, fields } from "./model";

export const columns = [...fields, "state"] as const;
export type Column = (typeof columns)[number];
const switches = [text.panel, text.ha, text.enabled];

export function EntityTable({
  matches,
  registry,
  indexed,
  selected,
  setSelected,
  editor,
  group,
  sort,
  setSort,
}: {
  sort: SortState<Column>;
  setSort: (next: SortState<Column>) => void;
  matches: EntityRow[];
  registry: RegistryModel;
  indexed: ReturnType<typeof createEntityPolicy>;
  selected: string[];
  setSelected: React.Dispatch<React.SetStateAction<string[]>>;
  editor: EntityPolicyEditor;
  group: Field | "";
}) {
  const status = useEntityPolicyStatus();
  return (
    <div className="@container overflow-auto rounded-surface border border-divider bg-surface">
      {status.error && <p role="alert">{status.error}</p>}
      <table className="w-full text-control text-left">
        <EntityTableHeader {...{ matches, selected, setSelected, sort, setSort }} />
        <tbody>
          {matches.map((row, index) => (
            <Fragment key={referenceKey(row.ref)}>
              {group && (index === 0 || matches[index - 1][group] !== row[group]) && (
                <tr className="border-t border-divider bg-background">
                  <th className="p-2" colSpan={1 + columns.length + switches.length}>
                    {row[group]}
                  </th>
                </tr>
              )}
              <Row
                key={referenceKey(row.ref)}
                {...{ row, registry }}
                rule={indexed.rule(row.id)}
                errors={status.failures[referenceKey(row.ref)]}
                selected={selected.includes(referenceKey(row.ref))}
                select={(checked) =>
                  setSelected((current) =>
                    checked
                      ? [...current, referenceKey(row.ref)]
                      : current.filter((key) => key !== referenceKey(row.ref)),
                  )
                }
                change={(update) => editor.change([row.ref], update)}
              />
            </Fragment>
          ))}
        </tbody>
      </table>
      {!matches.length && <p className="p-4">{text.noResults}</p>}
    </div>
  );
}

function EntityTableHeader({
  matches,
  selected,
  setSelected,
  sort,
  setSort,
}: {
  sort: SortState<Column>;
  setSort: (next: SortState<Column>) => void;
  matches: EntityRow[];
  selected: string[];
  setSelected: React.Dispatch<React.SetStateAction<string[]>>;
}) {
  return (
    <thead>
      <tr>
        <th className="p-2">
          <input
            type="checkbox"
            aria-label={text.selectAll}
            checked={
              matches.length > 0 && matches.every((row) => selected.includes(referenceKey(row.ref)))
            }
            onChange={(e) =>
              setSelected(e.target.checked ? matches.map((row) => referenceKey(row.ref)) : [])
            }
          />
        </th>
        {columns.map((column) => (
          <th className="p-2" key={column} aria-sort={ariaSort(sort, column)}>
            <SortButton
              label={column === "name" ? text.entity : text[column]}
              column={column}
              sort={sort}
              onSort={setSort}
            />
          </th>
        ))}
        {switches.map((label) => (
          <th className="p-2 font-semibold text-muted @7xl:whitespace-nowrap" key={label}>
            {label}
          </th>
        ))}
      </tr>
    </thead>
  );
}
