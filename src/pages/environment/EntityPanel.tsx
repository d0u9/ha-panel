import { useAllStates } from "../../data/hass-hooks";
import { type EntityRow, type Filter, filters, listEntities, search } from "./entities";
import type { Layout } from "./layout";

export const entityDragType = "application/x-my-home-entity";

interface EntityPanelProps {
  layout: Layout;
  query: string;
  filter: Filter;
  selected?: string;
  onQuery: (query: string) => void;
  onFilter: (filter: Filter) => void;
  onSelect: (id: string) => void;
  onRemove: (id: string) => void;
}

function EntityListRow({
  row,
  selected,
  onSelect,
  onRemove,
}: Pick<EntityPanelProps, "onSelect" | "onRemove"> & {
  row: EntityRow;
  selected: boolean;
}) {
  return (
    <li className="flex flex-wrap items-center gap-2 mb-2">
      <button
        className="panel-control flex-1 min-w-0 wrap-anywhere text-start *:block"
        type="button"
        draggable={!row.missing}
        disabled={row.missing}
        aria-pressed={selected}
        onClick={() => onSelect(row.id)}
        onDragStart={(event) => event.dataTransfer.setData(entityDragType, row.id)}
      >
        <strong>{row.name}</strong>
        <small>{row.id}</small>
        <span>{row.missing ? "Missing" : row.state}</span>
        {row.placed && <small className="text-muted">Placed</small>}
      </button>
      {row.placed && (
        <button
          className="panel-control"
          type="button"
          aria-label={`Remove ${row.name}`}
          onClick={() => onRemove(row.id)}
        >
          Remove
        </button>
      )}
    </li>
  );
}

export function EntityPanel(props: EntityPanelProps) {
  const { layout, selected, query, filter, onQuery, onFilter, onSelect, onRemove } = props;
  const rows = listEntities(useAllStates(), layout);
  const visible = search(rows, query, filter);

  return (
    <aside className="flex min-h-0 flex-col" aria-label="Entities">
      <input
        className="panel-control w-full"
        type="search"
        aria-label="Search entities"
        placeholder="Search entities"
        value={query}
        onChange={(event) => onQuery(event.currentTarget.value)}
      />
      <fieldset className="my-2 flex flex-wrap items-center gap-2" aria-label="Filter entities">
        {Object.entries(filters).map(([id, { label }]) => {
          const key = id as Filter;
          const count = key === filter ? visible.length : search(rows, query, key).length;
          return (
            <button
              key={id}
              className="panel-control"
              type="button"
              aria-pressed={key === filter}
              onClick={() => onFilter(key)}
            >
              {label} ({count})
            </button>
          );
        })}
      </fieldset>
      <ul className="my-2 min-h-0 overflow-auto">
        {visible.map((row) => (
          <EntityListRow
            key={row.id}
            row={row}
            selected={row.id === selected}
            onSelect={onSelect}
            onRemove={onRemove}
          />
        ))}
      </ul>
    </aside>
  );
}
