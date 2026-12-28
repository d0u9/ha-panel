import { useEntityPolicyStatus } from "../../data/use-entity-policy-status";
import { Checkbox } from "../../theme/Checkbox";
import { ariaSort, SortButton } from "../../theme/SortButton";
import type { SortColumn } from "./columns";
import text from "./en.json";
import { type RowProps, TableLineRow } from "./TableRow";
import type { TableView } from "./use-table-view";

function SelectAll({ view }: { view: TableView }) {
  const count = view.selection.devices.length + view.selection.entities.length;
  const checked = count > 0 && (count === view.present || "mixed");
  return <Checkbox aria-label={text.selectAll} checked={checked} onCheck={view.selectAll} />;
}

function Header({ view, columns }: Pick<RowProps, "view" | "columns">) {
  const button = (column: SortColumn) => (
    <SortButton label={text[column]} column={column} sort={view.sort} onSort={view.setSort} />
  );
  return (
    <thead>
      <tr>
        <th rowSpan={2} className="entity-table__name" aria-sort={ariaSort(view.sort, "name")}>
          <div className="flex items-center gap-2">
            <span className="entity-table__fold" />
            <SelectAll view={view} />
            {button("name")}
          </div>
        </th>
        {columns.map((column) => (
          <th rowSpan={2} key={column} aria-sort={ariaSort(view.sort, column)}>
            {button(column)}
          </th>
        ))}
        <th colSpan={3} scope="colgroup" className="entity-table__switches">
          {text.visibility}
        </th>
      </tr>
      <tr>
        {[text.visibleEnabled, text.visibleHa, text.visiblePanel].map((name) => (
          <th key={name} className="entity-table__switches">
            {name}
          </th>
        ))}
      </tr>
    </thead>
  );
}

export function EntityTable(props: RowProps) {
  const { view, columns } = props;
  const status = useEntityPolicyStatus();
  return (
    <>
      {status.error && <p role="alert">{status.error}</p>}
      <table className="entity-table">
        <Header {...{ view, columns }} />
        <tbody>
          {view.lines.map((line) => (
            <TableLineRow
              key={line.key}
              {...props}
              line={line}
              errors={line.kind === "entity" ? status.failures[line.row.key] : undefined}
            />
          ))}
        </tbody>
      </table>
      {view.empty && <p className="p-4">{text.noResults}</p>}
    </>
  );
}
