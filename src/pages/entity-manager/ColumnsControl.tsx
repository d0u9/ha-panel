import { Columns3 } from "lucide-react";
import { type Column, defaultColumns, optionalColumns } from "./columns";
import text from "./en.json";
import { Popover } from "./Popover";

export function ColumnsControl({
  columns,
  choose,
}: {
  columns: readonly Column[];
  choose: (columns: readonly Column[]) => void;
}) {
  return (
    <Popover
      className="panel-control"
      label={text.columns}
      trigger={
        <>
          <Columns3 size={15} aria-hidden="true" /> {text.columns}
        </>
      }
    >
      <div className="p-1">
        {optionalColumns.map((column) => (
          <label className="panel-option" key={column}>
            <input
              type="checkbox"
              checked={columns.includes(column)}
              onChange={(event) =>
                choose(
                  optionalColumns.filter((other) =>
                    other === column ? event.target.checked : columns.includes(other),
                  ),
                )
              }
            />
            {text[column]}
          </label>
        ))}
      </div>
      <div className="border-t border-divider p-2">
        <button
          type="button"
          className="panel-control w-full"
          onClick={() => choose(defaultColumns)}
        >
          {text.restoreColumns}
        </button>
      </div>
    </Popover>
  );
}
