import { ChevronsDownUp, ChevronsUpDown, Tag, X } from "lucide-react";
import { SaveActions } from "../../theme/SaveActions";
import { ColumnsControl } from "./ColumnsControl";
import type { Column } from "./columns";
import { defaultColumns } from "./columns";
import text from "./en.json";
import { LabelPicker } from "./LabelPicker";
import { noFilter } from "./lines";
import { type EntityRow, type Field, facetValues, fields } from "./model";
import { Popover } from "./Popover";
import type { Manager } from "./use-manager";
import type { TableView } from "./use-table-view";

// Labels have a filter of their own, for devices too.
const facets = fields.filter((field) => field !== "name" && field !== "labels");

function FacetFilter({ rows, view }: { rows: readonly EntityRow[]; view: TableView }) {
  return (
    <label className="panel-label">
      {text.filter}
      <select
        className="panel-control"
        value={view.facet}
        onChange={(event) => view.setFacet(event.target.value)}
      >
        <option value="">{text.all}</option>
        {facets.map((field) => (
          <optgroup key={field} label={text[field]}>
            {Array.from(new Set(rows.flatMap((row) => facetValues(row, field))))
              .sort()
              .map((value) => (
                <option key={value} value={JSON.stringify([field, value])}>
                  {value}
                </option>
              ))}
          </optgroup>
        ))}
      </select>
    </label>
  );
}

function LabelFilterControl({ manager, view }: { manager: Manager; view: TableView }) {
  const { ids, none } = view.labels;
  const count = ids.length + Number(none);
  return (
    <span className="inline-flex gap-1">
      <Popover
        className="panel-control"
        label={text.filterLabels}
        trigger={
          <>
            <Tag size={15} aria-hidden="true" /> {text.labels}
            {count > 0 && <span className="placed-badge tabular-nums">{count}</span>}
          </>
        }
      >
        <LabelPicker
          title={text.filterLabels}
          options={manager.options}
          checked={(id) => ids.includes(id)}
          onChange={(id, on) =>
            view.setLabels({ none, ids: on ? [...ids, id] : ids.filter((other) => other !== id) })
          }
          none={{ checked: none, onChange: (on) => view.setLabels({ ids, none: on }) }}
        />
      </Popover>
      {count > 0 && (
        <button
          type="button"
          className="panel-control px-2"
          aria-label={text.clearFilter}
          title={text.clearFilter}
          onClick={() => view.setLabels(noFilter)}
        >
          <X size={15} aria-hidden="true" />
        </button>
      )}
    </span>
  );
}

export function Toolbar({
  manager,
  view,
  columns,
  chooseColumns,
}: {
  manager: Manager;
  view: TableView;
  columns: readonly Column[];
  chooseColumns: (columns: readonly Column[]) => void;
}) {
  const Fold = view.allFolded ? ChevronsUpDown : ChevronsDownUp;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <SaveActions
        dirty={manager.dirty}
        saveDisabled={!manager.dirty || !manager.canSave || manager.saving}
        onSave={() => void manager.save()}
        onDiscard={manager.discard}
      />
      <input
        className="panel-control w-60"
        type="search"
        placeholder={text.search}
        aria-label={text.search}
        value={view.search}
        onChange={(event) => view.setSearch(event.target.value)}
      />
      <LabelFilterControl {...{ manager, view }} />
      <FacetFilter rows={manager.rows} view={view} />
      <label className="panel-label">
        {text.group}
        <select
          className="panel-control"
          value={view.group}
          onChange={(event) => view.setGroup(event.target.value as Field | "")}
        >
          <option value="">{text.none}</option>
          {fields.map((field) => (
            <option key={field} value={field}>
              {text[field]}
            </option>
          ))}
        </select>
      </label>
      {view.group && (
        <button
          type="button"
          className="panel-control"
          onClick={() => view.foldAll(!view.allFolded)}
        >
          <Fold size={15} aria-hidden="true" /> {view.allFolded ? text.expand : text.collapse}
        </button>
      )}
      <ColumnsControl columns={columns} choose={chooseColumns} defaults={defaultColumns} />
    </div>
  );
}
